from __future__ import annotations

import json
import logging
import time
from pathlib import Path

import numpy as np
import pymupdf as fitz

from ..config import Settings
from ..db import Database, parse_page_rotations, utc_now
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
    extract_text_by_page,
    inspect_pdf,
    open_pdf,
    replace_page_with_text_layer,
    strip_text_layer,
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


def _read_page_cache(path: Path) -> dict | None:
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


def _mark_cancelled(database: Database, document_id: str) -> None:
    database.update(
        document_id,
        ocr_status="cancelled",
        ocr_error=None,
        ocr_message="OCR cancelled",
        ocr_finished_at=utc_now(),
    )


def _clear_page_images(settings: Settings, document_id: str) -> None:
    root = document_dir(settings, document_id)
    for name in ("thumbnails", "previews"):
        directory = root / name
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


def _orientation_ready(settings: Settings, document_id: str) -> bool:
    folder = document_dir(settings, document_id)
    payload = _read_orientation(folder / "orientation.json")
    if payload is None:
        return False
    rotated = int(payload.get("rotated") or 0)
    return rotated == 0 or (folder / "oriented.pdf").exists()


def _low_confidence_count(pages: list[dict]) -> int:
    return sum(1 for page in pages if page.get("detected_angle") and not page.get("applied"))


def _prepare_oriented_pdf(
    *,
    database: Database,
    settings: Settings,
    document_id: str,
    stripped: Path,
    detector: OrientationDetector | None,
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

    try:
        classifier = detector or build_orientation_detector(settings)
    except Exception:
        logger.exception("Could not build the orientation detector for %s", document_id)
        return 0, 0

    pages: list[dict] = []
    page_count = 0
    try:
        document = open_pdf(stripped)
        try:
            page_count = document.page_count
            for index in range(page_count):
                page_number = index + 1
                if database.cancel_requested(document_id):
                    return None
                _update_progress(
                    database,
                    document_id,
                    pages_done=0,
                    message=f"Checking page orientation {page_number} of {page_count}",
                )
                page = document.load_page(index)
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
                        "Orientation detection failed for %s page %s", document_id, page_number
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
        finally:
            document.close()
    except Exception:
        logger.exception("Orientation preflight failed for %s; continuing without it", document_id)
        return 0, 0

    if database.cancel_requested(document_id):
        return None

    page_angles = {int(page["page"]): int(page["angle"]) for page in pages if page["applied"]}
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
    engine: OcrEngine,
    orientation_detector: OrientationDetector | None = None,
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
    render_path = folder / "render.pdf"
    output = folder / "ocr.pdf"
    cache_dir = folder / "ocr_pages"
    cache_dir.mkdir(parents=True, exist_ok=True)

    try:
        if not stripped.exists():
            _update_progress(
                database,
                document_id,
                pages_done=0,
                message="Stripping the existing PDF text layer",
            )
            strategy = strip_text_layer(
                source,
                stripped,
                dpi=settings.ocr_dpi,
                timeout=settings.gs_timeout_seconds,
            )
            logger.info("Stripped %s using %s", document_id, strategy)
        stripped_pages = inspect_pdf(stripped)
        if stripped_pages != page_count:
            raise PdfError("The stripped PDF does not have the expected number of pages.")

        result = _prepare_oriented_pdf(
            database=database,
            settings=settings,
            document_id=document_id,
            stripped=stripped,
            detector=orientation_detector,
        )
        if result is None:
            _mark_cancelled(database, document_id)
            return
        reoriented, low_confidence = result
        if reoriented:
            _update_progress(
                database,
                document_id,
                pages_done=0,
                message=(
                    f"Reoriented {reoriented} page{'s' if reoriented != 1 else ''}; starting OCR"
                ),
            )
        elif low_confidence:
            _update_progress(
                database,
                document_id,
                pages_done=0,
                message=(
                    f"Left {low_confidence} low-confidence page"
                    f"{'s' if low_confidence != 1 else ''} unchanged; starting OCR"
                ),
            )

        base_source = oriented if oriented.exists() else stripped
        if manual_rotations:
            write_rotated_pdf(base_source, render_path, manual_rotations)
            render_source = render_path
        else:
            render_path.unlink(missing_ok=True)
            render_source = base_source

        pages_done = sum(
            1
            for page_number in range(1, page_count + 1)
            if _read_page_cache(page_cache_path(settings, document_id, page_number)) is not None
        )
        if pages_done:
            _update_progress(
                database,
                document_id,
                pages_done=pages_done,
                message=f"Resuming OCR after page {pages_done}",
            )

        document = open_pdf(render_source)
        try:
            for page_number in range(1, page_count + 1):
                if database.cancel_requested(document_id):
                    _mark_cancelled(database, document_id)
                    return

                cache_path = page_cache_path(settings, document_id, page_number)
                cached = _read_page_cache(cache_path)
                if cached is None:
                    started = time.perf_counter()
                    if page_number == 1:
                        _update_progress(
                            database,
                            document_id,
                            pages_done=pages_done,
                            message=(
                                "Loading PP-OCRv6 medium models "
                                "(the first run downloads model weights)"
                            ),
                        )
                    page = document.load_page(page_number - 1)
                    pixmap = page.get_pixmap(
                        dpi=settings.ocr_dpi,
                        alpha=False,
                        colorspace=fitz.csRGB,
                    )
                    image = _pixmap_to_rgb_array(pixmap)
                    ocr_page: OcrPage = engine.process(image, page_number)
                    _write_json_atomic(cache_path, ocr_page.to_dict())
                    pages_done += 1
                    elapsed = time.perf_counter() - started
                    logger.info(
                        "OCR %s page %s/%s in %.2fs (%s lines)",
                        document_id,
                        page_number,
                        page_count,
                        elapsed,
                        len(ocr_page.lines),
                    )
                _update_progress(
                    database,
                    document_id,
                    pages_done=pages_done,
                    message=f"OCR page {page_number} of {page_count}",
                )
        finally:
            document.close()

        if database.cancel_requested(document_id):
            _mark_cancelled(database, document_id)
            return

        _update_progress(
            database,
            document_id,
            pages_done=page_count,
            message="Applying searchable OCR text layer",
        )
        pages_data = []
        for page_number in range(1, page_count + 1):
            cached = _read_page_cache(page_cache_path(settings, document_id, page_number))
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

        message = "OCR complete"
        if reoriented:
            message = f"OCR complete · {reoriented} page{'s' if reoriented != 1 else ''} reoriented"
        database.update(
            document_id,
            ocr_status="done",
            ocr_pages_done=page_count,
            ocr_error=None,
            ocr_message=message,
            ocr_finished_at=utc_now(),
            ocr_cancel_requested=0,
            ocr_stale_pages_json="[]",
            ocr_page_errors_json="{}",
        )
        logger.info(
            "OCR complete for %s: %s text lines inserted, %s skipped, %s pages reoriented",
            document_id,
            stats["inserted"],
            stats["skipped"],
            reoriented,
        )
    except Exception as exc:
        logger.exception("OCR failed for %s", document_id)
        database.update(
            document_id,
            ocr_status="failed",
            ocr_error=str(exc),
            ocr_message="OCR failed",
            ocr_finished_at=utc_now(),
        )


def run_page_ocr(
    *,
    database: Database,
    settings: Settings,
    document_id: str,
    page_number: int,
    engine: OcrEngine,
) -> None:
    """Re-recognize one page and replace its searchable PDF page."""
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
    try:
        document = open_pdf(base)
        try:
            page = document.load_page(page_number - 1)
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

        ocr_page = engine.process(image, page_number)
        payload = ocr_page.to_dict()
        payload["rotation"] = rotation

        current = database.get(document_id)
        if current is None or current["ocr_status"] != "done":
            return
        current_rotation = parse_page_rotations(current["page_rotations_json"]).get(page_number, 0)
        if current_rotation != rotation:
            return

        _write_json_atomic(page_cache_path(settings, document_id, page_number), payload)
        replace_page_with_text_layer(
            ocr_pdf,
            base,
            page_number,
            payload,
            rotation=rotation,
        )
        database.remove_stale_page(document_id, page_number)
        logger.info(
            "Page OCR refreshed for %s page %s (%s lines, rotation %s)",
            document_id,
            page_number,
            len(ocr_page.lines),
            rotation,
        )
    except Exception as exc:
        logger.exception("Page OCR failed for %s page %s", document_id, page_number)
        database.fail_page_ocr(document_id, page_number, str(exc))


def split_from_row(row) -> SplitState:
    return SplitState.model_validate(json.loads(row["split_json"]))
