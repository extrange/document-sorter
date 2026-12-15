from __future__ import annotations

import json
import logging
import time
from collections.abc import Callable
from pathlib import Path

import numpy as np
import pymupdf as fitz

from ..config import Settings
from ..db import Database, parse_page_rotations, parse_stale_pages, utc_now
from ..schemas import SplitState
from .ocr_engine import (
    OcrEngine,
    OcrPage,
    OrientationDetector,
    build_orientation_detector,
)
from .pdf import (
    PdfError,
    add_text_layer,
    build_working_pdf,
    existing_text_pages,
    extract_text_by_page,
    inspect_pdf,
    open_pdf,
    page_has_existing_text,
    replace_page_with_text_layer,
    replace_pages_with_text_layers,
    thumbnail_bucket_directories,
    write_oriented_pdf,
    write_rotated_pdf,
)

logger = logging.getLogger(__name__)


def document_dir(settings: Settings, document_id: str) -> Path:
    return settings.documents_dir / document_id


def page_cache_path(settings: Settings, document_id: str, page_number: int) -> Path:
    return document_dir(settings, document_id) / "ocr_pages" / f"{page_number:05d}.json"


def _write_json_atomic(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    temp.replace(path)


def read_page_cache(path: Path) -> dict | None:
    if not path.exists():
        return None
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    if not isinstance(payload, dict) or "lines" not in payload:
        return None
    return payload


def _pixmap_to_rgb_array(pixmap) -> np.ndarray:
    array = np.frombuffer(pixmap.samples, dtype=np.uint8)
    if pixmap.n == 3:
        return array.reshape(pixmap.height, pixmap.width, 3)
    if pixmap.n == 4:
        return array.reshape(pixmap.height, pixmap.width, 4)[:, :, :3]
    if pixmap.n == 1:
        return np.repeat(array.reshape(pixmap.height, pixmap.width, 1), 3, axis=2)
    raise RuntimeError(f"Unsupported pixmap channel count: {pixmap.n}")


def _update_progress(
    database: Database,
    document_id: str,
    *,
    pages_done: int,
    message: str,
) -> None:
    database.update(
        document_id,
        ocr_pages_done=pages_done,
        ocr_message=message,
    )


def _start_phase(
    database: Database,
    document_id: str,
    *,
    phase: str,
    done: int,
    total: int,
    message: str,
    pages_done: int | None = None,
) -> None:
    fields = {
        "ocr_phase": phase,
        "ocr_phase_started_at": utc_now(),
        "ocr_phase_done": done,
        "ocr_phase_total": total,
        "ocr_message": message,
    }
    if pages_done is not None:
        fields["ocr_pages_done"] = pages_done
    database.update(document_id, **fields)


def _phase_progress(
    database: Database,
    document_id: str,
    *,
    done: int,
    message: str,
    pages_done: int | None = None,
) -> None:
    fields = {
        "ocr_phase_done": done,
        "ocr_message": message,
    }
    if pages_done is not None:
        fields["ocr_pages_done"] = pages_done
    database.update(document_id, **fields)


def _mark_cancelled(database: Database, document_id: str) -> None:
    database.update(
        document_id,
        ocr_status="cancelled",
        ocr_error=None,
        ocr_message="OCR cancelled",
        ocr_finished_at=utc_now(),
        ocr_phase=None,
        ocr_phase_started_at=None,
    )


def _clear_page_images(settings: Settings, document_id: str) -> None:
    root = document_dir(settings, document_id)
    for directory in [root / "thumbnails", *thumbnail_bucket_directories(root), root / "previews"]:
        if directory.exists():
            for path in directory.glob("*"):
                path.unlink(missing_ok=True)


def _clear_page_cache(settings: Settings, document_id: str, page_number: int) -> None:
    page_cache_path(settings, document_id, page_number).unlink(missing_ok=True)


def _read_orientation(path: Path) -> dict | None:
    if not path.exists():
        return None
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    return payload if isinstance(payload, dict) else None


def text_pages_path(settings: Settings, document_id: str) -> Path:
    return document_dir(settings, document_id) / "text_pages.json"


def _read_text_pages(settings: Settings, document_id: str) -> list[int] | None:
    payload = _read_orientation(text_pages_path(settings, document_id))
    if payload is None:
        return None
    return parse_stale_pages(json.dumps(payload.get("pages") or []))


def _write_text_pages(
    settings: Settings,
    document_id: str,
    pages: list[int],
) -> None:
    _write_json_atomic(
        text_pages_path(settings, document_id),
        {
            "pages": sorted(pages),
            "visible_text_min_chars": settings.ocr_visible_text_min_chars,
            "scan_image_coverage": settings.ocr_scan_image_coverage,
            "detected_at": utc_now(),
        },
    )


def _detect_text_pages(settings: Settings, source: Path) -> list[int]:
    if not settings.ocr_skip_existing_text:
        return []
    try:
        return existing_text_pages(
            source,
            visible_min_chars=settings.ocr_visible_text_min_chars,
            scan_image_coverage=settings.ocr_scan_image_coverage,
        )
    except Exception:
        logger.exception("Could not check for existing text pages")
        return []


def _skip_payload(engine: OcrEngine | None, *, rotation: int = 0) -> dict:
    return {
        "engine": engine.name if engine is not None else "existing text",
        "skipped": True,
        "reason": "existing_text",
        "lines": [],
        "rotation": rotation,
        "image_width": 0,
        "image_height": 0,
    }


def _orientation_ready(settings: Settings, document_id: str) -> bool:
    folder = document_dir(settings, document_id)
    payload = _read_orientation(folder / "orientation.json")
    if payload is None:
        return False
    rotated = int(payload.get("rotated") or 0)
    return rotated == 0 or (folder / "oriented.pdf").exists()


def _low_confidence_count(pages: list[dict]) -> int:
    return sum(
        1
        for page in pages
        if not page.get("skipped") and page.get("detected_angle") and not page.get("applied")
    )


def _prepare_oriented_pdf(
    *,
    database: Database,
    settings: Settings,
    document_id: str,
    stripped: Path,
    pages_to_ocr: list[int],
    skipped_pages: set[int],
    detector: OrientationDetector | None,
    detector_factory: Callable[[], OrientationDetector] | None = None,
) -> tuple[int, int] | None:
    """Detect page orientation and build ``oriented.pdf`` when needed.

    Returns ``(rotated_pages, low_confidence_pages)``, or ``None`` when the job
    was cancelled. Orientation failures never fail the OCR job: the pages are
    left as-is and OCR continues.
    """
    folder = document_dir(settings, document_id)
    oriented = folder / "oriented.pdf"
    orientation_path = folder / "orientation.json"

    if _orientation_ready(settings, document_id):
        payload = _read_orientation(orientation_path) or {}
        pages = payload.get("pages") or []
        return int(payload.get("rotated") or 0), _low_confidence_count(pages)

    page_count = inspect_pdf(stripped)
    pages: list[dict] = [
        {
            "page": page,
            "angle": 0,
            "detected_angle": 0,
            "score": 0.0,
            "applied": False,
            "skipped": True,
        }
        for page in sorted(skipped_pages)
        if 1 <= page <= page_count
    ]

    if pages_to_ocr:
        try:
            classifier = detector
            if classifier is None:
                classifier = (
                    detector_factory()
                    if detector_factory is not None
                    else build_orientation_detector(settings)
                )
        except Exception:
            logger.exception("Could not build the orientation detector for %s", document_id)
            return 0, 0

        total = len(pages_to_ocr)
        checked = 0
        _start_phase(
            database,
            document_id,
            phase="orientation",
            done=0,
            total=total,
            message=f"Checking page orientation 1 of {total}",
        )
        try:
            document = open_pdf(stripped)
            try:
                for page_number in pages_to_ocr:
                    if database.cancel_requested(document_id):
                        return None
                    page = document.load_page(page_number - 1)
                    pixmap = page.get_pixmap(
                        dpi=settings.ocr_orientation_dpi,
                        alpha=False,
                        colorspace=fitz.csRGB,
                    )
                    image = _pixmap_to_rgb_array(pixmap)
                    try:
                        angle, score = classifier.detect(image, page_number)
                    except Exception:
                        logger.exception(
                            "Orientation detection failed for %s page %s",
                            document_id,
                            page_number,
                        )
                        angle, score = 0, 0.0
                    applied = (
                        angle in {90, 180, 270} and score >= settings.ocr_orientation_min_confidence
                    )
                    pages.append(
                        {
                            "page": page_number,
                            "angle": angle if applied else 0,
                            "detected_angle": angle,
                            "score": round(float(score), 4),
                            "applied": applied,
                        }
                    )
                    checked += 1
                    next_page = min(total, checked + 1)
                    _phase_progress(
                        database,
                        document_id,
                        done=checked,
                        message=f"Checking page orientation {next_page} of {total}",
                    )
            finally:
                document.close()
        except Exception:
            logger.exception(
                "Orientation preflight failed for %s; continuing without it", document_id
            )
            return 0, 0

        if database.cancel_requested(document_id):
            return None

    pages.sort(key=lambda item: int(item["page"]))
    page_angles = {
        int(page["page"]): int(page["angle"])
        for page in pages
        if page["applied"] and not page.get("skipped")
    }
    rotated = len(page_angles)
    try:
        if rotated:
            write_oriented_pdf(stripped, oriented, page_angles)
            render_path = folder / "render.pdf"
            render_path.unlink(missing_ok=True)
            for page_number in page_angles:
                _clear_page_cache(settings, document_id, page_number)
        else:
            oriented.unlink(missing_ok=True)
        _write_json_atomic(
            orientation_path,
            {
                "dpi": settings.ocr_orientation_dpi,
                "min_confidence": settings.ocr_orientation_min_confidence,
                "rotated": rotated,
                "pages": pages,
            },
        )
    except Exception:
        logger.exception("Could not write orientation artifacts for %s", document_id)
        oriented.unlink(missing_ok=True)
        return 0, 0

    _clear_page_images(settings, document_id)
    low_confidence = _low_confidence_count(pages)
    logger.info(
        "Orientation for %s: %s of %s pages reoriented, %s low-confidence pages left as-is",
        document_id,
        rotated,
        page_count,
        low_confidence,
    )
    return rotated, low_confidence


def run_ocr_job(
    *,
    database: Database,
    settings: Settings,
    document_id: str,
    engine: OcrEngine | None = None,
    orientation_detector: OrientationDetector | None = None,
    engine_factory: Callable[[], OcrEngine] | None = None,
    orientation_factory: Callable[[], OrientationDetector] | None = None,
) -> None:
    row = database.get(document_id)
    if row is None:
        return
    page_count: int = row["page_count"]
    manual_rotations = parse_page_rotations(row["page_rotations_json"])
    reoriented = 0
    folder = document_dir(settings, document_id)
    source = folder / "source.pdf"
    stripped = folder / "stripped.pdf"
    oriented = folder / "oriented.pdf"
    orientation_path = folder / "orientation.json"
    render_path = folder / "render.pdf"
    output = folder / "ocr.pdf"
    cache_dir = folder / "ocr_pages"
    cache_dir.mkdir(parents=True, exist_ok=True)

    try:
        previous_text_pages = _read_text_pages(settings, document_id)
        text_pages = previous_text_pages if settings.ocr_skip_existing_text else None
        if text_pages is None:
            if not settings.ocr_skip_existing_text and previous_text_pages:
                stripped.unlink(missing_ok=True)
                orientation_path.unlink(missing_ok=True)
                oriented.unlink(missing_ok=True)
                render_path.unlink(missing_ok=True)
            _update_progress(
                database,
                document_id,
                pages_done=0,
                message="Checking for pages that already have text",
            )
            text_pages = _detect_text_pages(settings, source)
            if text_pages and stripped.exists():
                stripped.unlink(missing_ok=True)
                orientation_path.unlink(missing_ok=True)
                oriented.unlink(missing_ok=True)
                render_path.unlink(missing_ok=True)
            _write_text_pages(settings, document_id, text_pages)
        text_pages = [page for page in text_pages if 1 <= page <= page_count]
        skipped_pages = set(text_pages)
        pages_to_ocr = [
            page_number
            for page_number in range(1, page_count + 1)
            if page_number not in skipped_pages
        ]
        database.update(
            document_id,
            ocr_skipped_pages_json=json.dumps(text_pages),
        )

        if not stripped.exists():
            _update_progress(
                database,
                document_id,
                pages_done=0,
                message=(
                    "Preparing pages with existing text"
                    if text_pages
                    else "Stripping the existing PDF text layer"
                ),
            )
            strategy = build_working_pdf(
                source,
                stripped,
                text_pages,
                dpi=settings.ocr_dpi,
                timeout=settings.gs_timeout_seconds,
            )
            logger.info("Prepared %s using %s", document_id, strategy)
        stripped_pages = inspect_pdf(stripped)
        if stripped_pages != page_count:
            raise PdfError("The working PDF does not have the expected number of pages.")

        for page_number in text_pages:
            _write_json_atomic(
                page_cache_path(settings, document_id, page_number),
                _skip_payload(engine),
            )

        result = _prepare_oriented_pdf(
            database=database,
            settings=settings,
            document_id=document_id,
            stripped=stripped,
            pages_to_ocr=pages_to_ocr,
            skipped_pages=skipped_pages,
            detector=orientation_detector,
            detector_factory=orientation_factory,
        )
        if result is None:
            _mark_cancelled(database, document_id)
            return
        reoriented, low_confidence = result

        base_source = oriented if oriented.exists() else stripped
        if manual_rotations:
            write_rotated_pdf(base_source, render_path, manual_rotations)
            render_source = render_path
        else:
            render_path.unlink(missing_ok=True)
            render_source = base_source

        pages_done = sum(
            1
            for page_number in pages_to_ocr
            if read_page_cache(page_cache_path(settings, document_id, page_number)) is not None
        )
        phase_note: list[str] = []
        if reoriented:
            phase_note.append(f"{reoriented} page{'s' if reoriented != 1 else ''} reoriented")
        if low_confidence:
            phase_note.append(
                f"{low_confidence} low-confidence page"
                f"{'s' if low_confidence != 1 else ''} left unchanged"
            )
        if text_pages:
            phase_note.append(
                f"{len(text_pages)} page{'s' if len(text_pages) != 1 else ''} kept as-is"
            )
        ocr_engine = engine
        if pages_to_ocr:
            _start_phase(
                database,
                document_id,
                phase="ocr",
                done=pages_done,
                total=len(pages_to_ocr),
                message="; ".join(
                    [
                        *phase_note,
                        "loading OCR models" if ocr_engine is None else "starting OCR",
                    ]
                ),
                pages_done=pages_done,
            )
            if ocr_engine is None:
                if engine_factory is None:
                    raise PdfError("The OCR engine is not available.")
                _phase_progress(
                    database,
                    document_id,
                    done=pages_done,
                    message=(
                        "Loading PP-OCRv6 medium models (the first run downloads model weights)"
                    ),
                    pages_done=pages_done,
                )
                ocr_engine = engine_factory()
            if pages_done:
                _phase_progress(
                    database,
                    document_id,
                    done=pages_done,
                    message=f"Resuming OCR after page {pages_done} of {len(pages_to_ocr)}",
                    pages_done=pages_done,
                )
            else:
                _phase_progress(
                    database,
                    document_id,
                    done=0,
                    message=f"OCR page 1 of {len(pages_to_ocr)}",
                    pages_done=0,
                )
        else:
            _start_phase(
                database,
                document_id,
                phase="finalizing",
                done=1,
                total=1,
                message="No OCR needed; assembling the searchable PDF",
            )

        if pages_to_ocr:
            if ocr_engine is None:
                raise PdfError("The OCR engine is not available.")
            document = open_pdf(render_source)
            try:
                for page_number in pages_to_ocr:
                    if database.cancel_requested(document_id):
                        _mark_cancelled(database, document_id)
                        return

                    cache_path = page_cache_path(settings, document_id, page_number)
                    cached = read_page_cache(cache_path)
                    if cached is None:
                        started = time.perf_counter()
                        page = document.load_page(page_number - 1)
                        pixmap = page.get_pixmap(
                            dpi=settings.ocr_dpi,
                            alpha=False,
                            colorspace=fitz.csRGB,
                        )
                        image = _pixmap_to_rgb_array(pixmap)
                        ocr_page: OcrPage = ocr_engine.process(image, page_number)
                        _write_json_atomic(cache_path, ocr_page.to_dict())
                        pages_done += 1
                        elapsed = time.perf_counter() - started
                        logger.info(
                            "OCR %s page %s/%s in %.2fs (%s lines)",
                            document_id,
                            pages_done,
                            len(pages_to_ocr),
                            elapsed,
                            len(ocr_page.lines),
                        )
                    _phase_progress(
                        database,
                        document_id,
                        done=pages_done,
                        message=f"OCR page {pages_done} of {len(pages_to_ocr)}",
                        pages_done=pages_done,
                    )
            finally:
                document.close()

        if database.cancel_requested(document_id):
            _mark_cancelled(database, document_id)
            return

        database.update(
            document_id,
            ocr_phase="finalizing",
            ocr_phase_started_at=utc_now(),
            ocr_phase_done=1,
            ocr_phase_total=1,
            ocr_message="Applying searchable OCR text layer",
        )
        pages_data = []
        for page_number in range(1, page_count + 1):
            cached = read_page_cache(page_cache_path(settings, document_id, page_number))
            if cached is None:
                raise PdfError(f"Missing OCR data for page {page_number}.")
            pages_data.append(cached)

        stats = add_text_layer(
            render_source,
            output,
            pages_data,
            title=row["original_filename"],
        )
        extracted = extract_text_by_page(output)
        if any(page_data.get("lines") for page_data in pages_data) and not any(
            text.strip() for text in extracted
        ):
            raise PdfError("The generated PDF has no extractable OCR text.")

        parts = ["OCR complete"]
        if reoriented:
            parts.append(f"{reoriented} page{'s' if reoriented != 1 else ''} reoriented")
        if text_pages:
            parts.append(
                f"{len(text_pages)} page{'s' if len(text_pages) != 1 else ''} already had text"
            )
        database.update(
            document_id,
            ocr_status="done",
            ocr_pages_done=len(pages_to_ocr),
            ocr_error=None,
            ocr_message=" · ".join(parts),
            ocr_finished_at=utc_now(),
            ocr_cancel_requested=0,
            ocr_phase=None,
            ocr_phase_started_at=None,
            ocr_phase_done=len(pages_to_ocr),
            ocr_phase_total=len(pages_to_ocr),
            ocr_skipped_pages_json=json.dumps(text_pages),
            ocr_stale_pages_json="[]",
            ocr_page_errors_json="{}",
        )
        logger.info(
            "OCR complete for %s: %s text lines inserted, %s skipped, %s pages reoriented, "
            "%s pages kept as-is",
            document_id,
            stats["inserted"],
            stats["skipped"],
            reoriented,
            len(text_pages),
        )
    except Exception as exc:
        logger.exception("OCR failed for %s", document_id)
        database.update(
            document_id,
            ocr_status="failed",
            ocr_error=str(exc),
            ocr_message="OCR failed",
            ocr_finished_at=utc_now(),
            ocr_phase=None,
            ocr_phase_started_at=None,
        )


def run_page_ocr(
    *,
    database: Database,
    settings: Settings,
    document_id: str,
    page_number: int,
    engine: OcrEngine | None = None,
    engine_factory: Callable[[], OcrEngine] | None = None,
    deferred_replace: bool = False,
) -> dict | None:
    """Re-recognize one page and replace its searchable PDF page.

    With *deferred_replace*, the page cache is written and the payload is
    returned without touching the searchable PDF or the stale-page marker;
    the caller persists it (see ``run_page_ocrs``) so a batch of pages costs
    a single PDF save instead of one full-document save per page.
    """
    row = database.get(document_id)
    if row is None or row["ocr_status"] != "done":
        return
    page_count = int(row["page_count"])
    if page_number < 1 or page_number > page_count:
        return

    folder = document_dir(settings, document_id)
    ocr_pdf = folder / "ocr.pdf"
    if not ocr_pdf.exists():
        database.fail_page_ocr(document_id, page_number, "The OCR PDF is not ready.")
        return
    base = folder / "oriented.pdf"
    if not base.exists():
        base = folder / "stripped.pdf"
    if not base.exists():
        database.fail_page_ocr(document_id, page_number, "The OCR working copy is missing.")
        return

    rotation = parse_page_rotations(row["page_rotations_json"]).get(page_number, 0)
    text_pages = _read_text_pages(settings, document_id) if settings.ocr_skip_existing_text else []
    try:
        skipped = False
        image = None
        document = open_pdf(base)
        try:
            page = document.load_page(page_number - 1)
            if text_pages is not None:
                skipped = page_number in text_pages
            else:
                skipped = page_has_existing_text(
                    page,
                    visible_min_chars=settings.ocr_visible_text_min_chars,
                    scan_image_coverage=settings.ocr_scan_image_coverage,
                )
            if not skipped:
                if rotation in {90, 180, 270}:
                    page.set_rotation((page.rotation + rotation) % 360)
                pixmap = page.get_pixmap(
                    dpi=settings.ocr_dpi,
                    alpha=False,
                    colorspace=fitz.csRGB,
                )
                image = _pixmap_to_rgb_array(pixmap)
        finally:
            document.close()

        current = database.get(document_id)
        if current is None or current["ocr_status"] != "done":
            return
        current_rotation = parse_page_rotations(current["page_rotations_json"]).get(page_number, 0)
        if current_rotation != rotation:
            return

        if skipped:
            payload = _skip_payload(engine, rotation=rotation)
            _write_json_atomic(page_cache_path(settings, document_id, page_number), payload)
            if deferred_replace:
                return payload
            replace_started = time.perf_counter()
            replace_page_with_text_layer(
                ocr_pdf,
                base,
                page_number,
                payload,
                rotation=rotation,
            )
            database.remove_stale_page(document_id, page_number)
            logger.info(
                "Page rotation refreshed for %s page %s without OCR (existing text, replace %.2fs)",
                document_id,
                page_number,
                time.perf_counter() - replace_started,
            )
            return payload

        if image is None:
            raise PdfError("The page could not be rendered for OCR.")
        if engine is None:
            if engine_factory is None:
                raise PdfError("The OCR engine is not available.")
            engine = engine_factory()
        ocr_started = time.perf_counter()
        ocr_page: OcrPage = engine.process(image, page_number)
        ocr_seconds = time.perf_counter() - ocr_started
        payload = ocr_page.to_dict()
        payload["rotation"] = rotation

        _write_json_atomic(page_cache_path(settings, document_id, page_number), payload)
        if deferred_replace:
            logger.debug(
                "Page %s payload ready for %s (%s lines, ocr %.2fs, deferred replace)",
                page_number,
                document_id,
                len(ocr_page.lines),
                ocr_seconds,
            )
            return payload
        replace_started = time.perf_counter()
        replace_page_with_text_layer(
            ocr_pdf,
            base,
            page_number,
            payload,
            rotation=rotation,
        )
        database.remove_stale_page(document_id, page_number)
        logger.info(
            "Page OCR refreshed for %s page %s (%s lines, rotation %s, ocr %.2fs, replace %.2fs)",
            document_id,
            page_number,
            len(ocr_page.lines),
            rotation,
            ocr_seconds,
            time.perf_counter() - replace_started,
        )
        return payload
    except Exception as exc:
        logger.exception("Page OCR failed for %s page %s", document_id, page_number)
        database.fail_page_ocr(document_id, page_number, str(exc))


def run_page_ocrs(
    *,
    database: Database,
    settings: Settings,
    document_id: str,
    page_numbers: list[int],
    engine_factory: Callable[[], OcrEngine] | None = None,
) -> None:
    """Re-recognize several pages, then persist them in a single PDF save.

    Per-page failures are recorded on those pages only (see
    ``run_page_ocr``); a failure of the shared save fails every page in the
    batch so they can be retried.
    """
    started = time.perf_counter()
    payloads: dict[int, dict] = {}
    for page_number in page_numbers:
        payload = run_page_ocr(
            database=database,
            settings=settings,
            document_id=document_id,
            page_number=page_number,
            engine_factory=engine_factory,
            deferred_replace=True,
        )
        if payload is not None:
            payloads[page_number] = payload
    if not payloads:
        return

    folder = document_dir(settings, document_id)
    ocr_pdf = folder / "ocr.pdf"
    base = folder / "oriented.pdf"
    if not base.exists():
        base = folder / "stripped.pdf"
    rotations = {page: int(payload.get("rotation") or 0) for page, payload in payloads.items()}
    try:
        replace_pages_with_text_layers(ocr_pdf, base, payloads, rotations)
    except Exception as exc:
        logger.exception("Batch page replace failed for %s", document_id)
        for page_number in payloads:
            database.fail_page_ocr(document_id, page_number, str(exc))
        return
    for page_number in payloads:
        database.remove_stale_page(document_id, page_number)
    logger.info(
        "Page OCR refreshed in batch for %s (%s pages, %.2fs)",
        document_id,
        len(payloads),
        time.perf_counter() - started,
    )


def split_from_row(row) -> SplitState:
    return SplitState.model_validate(json.loads(row["split_json"]))
