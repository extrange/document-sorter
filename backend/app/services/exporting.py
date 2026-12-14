from __future__ import annotations

import re
import tempfile
import unicodedata
import zipfile
from pathlib import Path

import yaml

from ..config import Settings
from ..schemas import Segment, SplitState
from ..splitting import format_ranges
from .pdf import slice_pdf


def safe_filename(title: str, fallback: str = "document") -> str:
    normalized = unicodedata.normalize("NFKC", title or "")
    cleaned = re.sub(r"[^\w\s.-]+", "-", normalized, flags=re.UNICODE)
    cleaned = re.sub(r"[\s_-]+", " ", cleaned).strip(" .-_")
    cleaned = cleaned[:90].strip()
    return cleaned or fallback


def _document_filename(index: int, segment: Segment) -> str:
    title = safe_filename(segment.title, fallback=f"Document {index + 1}")
    return f"{index + 1:03d} - {title}.pdf"


def build_manifest(split: SplitState, *, source_filename: str, page_count: int) -> dict:
    documents = []
    for index, segment in enumerate(split.documents):
        documents.append(
            {
                "file": _document_filename(index, segment),
                "title": segment.title,
                "pages": format_ranges(segment.pages),
            }
        )
    manifest = {
        "source": source_filename,
        "page_count": page_count,
        "documents": documents,
    }
    if split.excluded_pages:
        manifest["excluded_pages"] = format_ranges(split.excluded_pages)
    return manifest


def create_export_zip(
    *,
    settings: Settings,
    ocr_pdf: Path,
    split: SplitState,
    source_filename: str,
    page_count: int,
) -> Path:
    export_dir = settings.data_dir / "tmp"
    export_dir.mkdir(parents=True, exist_ok=True)
    work_dir = Path(tempfile.mkdtemp(prefix="export-", dir=export_dir))
    zip_path = work_dir / "documents.zip"
    try:
        with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_STORED) as archive:
            for index, segment in enumerate(split.documents):
                filename = _document_filename(index, segment)
                pdf_path = work_dir / filename
                slice_pdf(
                    ocr_pdf,
                    segment.pages,
                    pdf_path,
                    title=segment.title,
                    subject=f"Pages {format_ranges(segment.pages)} of {source_filename}",
                )
                archive.write(pdf_path, arcname=filename)
                pdf_path.unlink(missing_ok=True)
            manifest = build_manifest(split, source_filename=source_filename, page_count=page_count)
            archive.writestr(
                "manifest.yaml",
                yaml.safe_dump(
                    manifest,
                    allow_unicode=True,
                    default_flow_style=False,
                    sort_keys=False,
                    width=100,
                ),
            )
        final_path = work_dir / "result.zip"
        zip_path.replace(final_path)
        return final_path
    except Exception:
        import shutil

        shutil.rmtree(work_dir, ignore_errors=True)
        raise


def create_segment_pdf(
    *,
    settings: Settings,
    ocr_pdf: Path,
    segment: Segment,
    source_filename: str,
) -> Path:
    export_dir = settings.data_dir / "tmp"
    export_dir.mkdir(parents=True, exist_ok=True)
    work_dir = Path(tempfile.mkdtemp(prefix="segment-", dir=export_dir))
    filename = f"{safe_filename(segment.title, fallback='document')}.pdf"
    path = work_dir / filename
    slice_pdf(
        ocr_pdf,
        segment.pages,
        path,
        title=segment.title,
        subject=f"Pages {format_ranges(segment.pages)} of {source_filename}",
    )
    return path
