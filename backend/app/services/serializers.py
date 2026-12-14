from __future__ import annotations

from pathlib import Path

from ..config import Settings
from ..db import parse_page_errors, parse_page_rotations, parse_stale_pages
from ..schemas import (
    DocumentDetail,
    DocumentSummary,
    OcrInfo,
    PageOcrInfo,
    SplitState,
    ValidationInfo,
)
from ..splitting import validate_split


def engine_label(settings: Settings) -> str:
    if settings.ocr_engine.lower() in {"mock", "none", "test"}:
        return "Mock OCR (development)"
    return "PP-OCRv6 medium"


def ocr_info(row, settings: Settings) -> OcrInfo:
    status = row["ocr_status"]
    page_count = int(row["page_count"])
    pages_done = int(row["ocr_pages_done"] or 0)
    output = settings.documents_dir / row["id"] / "ocr.pdf"
    progress = 1.0 if status == "done" else min(1.0, pages_done / max(1, page_count))
    return OcrInfo(
        status=status,
        pages_done=pages_done,
        page_count=page_count,
        progress=progress,
        message=row["ocr_message"],
        error=row["ocr_error"],
        engine=engine_label(settings),
        device=settings.ocr_device,
        started_at=row["ocr_started_at"],
        finished_at=row["ocr_finished_at"],
        cancel_requested=bool(row["ocr_cancel_requested"]),
        can_download=status == "done" and output.exists(),
    )


def validation_for_split(split: SplitState, page_count: int) -> ValidationInfo:
    return validate_split(split, page_count)


def document_summary(row, settings: Settings) -> DocumentSummary:
    split = SplitState.model_validate_json(row["split_json"])
    return DocumentSummary(
        id=row["id"],
        filename=row["original_filename"],
        page_count=row["page_count"],
        size_bytes=row["size_bytes"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
        document_count=len(split.documents),
        ocr=ocr_info(row, settings),
    )


def document_detail(
    row,
    settings: Settings,
    *,
    split: SplitState | None = None,
) -> DocumentDetail:
    split = split or SplitState.model_validate_json(row["split_json"])
    page_count = int(row["page_count"])
    base = document_summary(row, settings)
    ocr_pdf = settings.documents_dir / row["id"] / "ocr.pdf"
    source = settings.documents_dir / row["id"] / "source.pdf"
    rotations = parse_page_rotations(row["page_rotations_json"])
    return DocumentDetail(
        **base.model_dump(),
        split=split,
        validation=validation_for_split(split, page_count),
        page_rotations={str(page): rotation for page, rotation in rotations.items()},
        page_ocr=PageOcrInfo(
            pending_pages=parse_stale_pages(row["ocr_stale_pages_json"]),
            errors={
                str(page): message
                for page, message in parse_page_errors(row["ocr_page_errors_json"]).items()
            },
        ),
        source_available=source.exists(),
        ocr_pdf_available=ocr_pdf.exists(),
    )


def document_paths(settings: Settings, document_id: str) -> dict[str, Path]:
    root = settings.documents_dir / document_id
    return {
        "root": root,
        "source": root / "source.pdf",
        "stripped": root / "stripped.pdf",
        "oriented": root / "oriented.pdf",
        "ocr": root / "ocr.pdf",
        "pages": root / "ocr_pages",
        "thumbnails": root / "thumbnails",
        "previews": root / "previews",
    }
