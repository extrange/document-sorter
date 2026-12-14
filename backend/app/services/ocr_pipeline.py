from __future__ import annotations

import json
import logging
import time
from pathlib import Path

import numpy as np
import pymupdf as fitz

from ..config import Settings
from ..db import Database, utc_now
from ..schemas import SplitState
from .ocr_engine import OcrEngine, OcrPage
from .pdf import (
    PdfError,
    add_text_layer,
    extract_text_by_page,
    inspect_pdf,
    open_pdf,
    strip_text_layer,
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


def run_ocr_job(
    *,
    database: Database,
    settings: Settings,
    document_id: str,
    engine: OcrEngine,
) -> None:
    row = database.get(document_id)
    if row is None:
        return
    page_count: int = row["page_count"]
    folder = document_dir(settings, document_id)
    source = folder / "source.pdf"
    stripped = folder / "stripped.pdf"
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

        document = open_pdf(stripped)
        try:
            for page_number in range(1, page_count + 1):
                if database.cancel_requested(document_id):
                    database.update(
                        document_id,
                        ocr_status="cancelled",
                        ocr_error=None,
                        ocr_message="OCR cancelled",
                        ocr_finished_at=utc_now(),
                    )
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
            database.update(
                document_id,
                ocr_status="cancelled",
                ocr_error=None,
                ocr_message="OCR cancelled",
                ocr_finished_at=utc_now(),
            )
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
            stripped,
            output,
            pages_data,
            title=row["original_filename"],
        )
        extracted = extract_text_by_page(output)
        if any(page_data.get("lines") for page_data in pages_data) and not any(
            text.strip() for text in extracted
        ):
            raise PdfError("The generated PDF has no extractable OCR text.")

        database.update(
            document_id,
            ocr_status="done",
            ocr_pages_done=page_count,
            ocr_error=None,
            ocr_message="OCR complete",
            ocr_finished_at=utc_now(),
            ocr_cancel_requested=0,
        )
        logger.info(
            "OCR complete for %s: %s text lines inserted, %s skipped",
            document_id,
            stats["inserted"],
            stats["skipped"],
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


def split_from_row(row) -> SplitState:
    return SplitState.model_validate(json.loads(row["split_json"]))
