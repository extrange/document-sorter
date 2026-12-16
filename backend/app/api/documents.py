from __future__ import annotations

import json
import shutil
import sqlite3
import uuid
from pathlib import Path
from urllib.parse import quote

from fastapi import APIRouter, File, HTTPException, Request, UploadFile, status
from fastapi.responses import FileResponse, Response
from starlette.background import BackgroundTask

from ..config import Settings
from ..db import Database, parse_page_rotations, parse_stale_pages, utc_now
from ..schemas import (
    DocumentDetail,
    DocumentSummary,
    MessageResponse,
    OcrStartRequest,
    PageRotationBatch,
    PageRotationUpdate,
    PageText,
    PageTextLine,
    SplitImportRequest,
    SplitImportResponse,
    SplitState,
    SplitUpdate,
)
from ..services.exporting import (
    create_export_zip,
    create_segment_pdf,
    safe_filename,
)
from ..services.ocr_pipeline import page_cache_path, read_page_cache, split_from_row
from ..services.pdf import (
    THUMBNAIL_WIDTH_BUCKETS,
    PdfError,
    apply_page_rotations,
    create_thumbnail,
    inspect_pdf,
    render_page_detail,
    thumbnail_bucket_directories,
)
from ..services.serializers import document_detail, document_paths, document_summary
from ..splitting import SplitValidationError, normalize_split, validate_split
from ..yaml_split import YamlImportError, dump_split_yaml, parse_split_yaml

router = APIRouter(prefix="/api/documents", tags=["documents"])


def _settings(request: Request) -> Settings:
    return request.app.state.settings


def _database(request: Request) -> Database:
    return request.app.state.database


def _get_row(request: Request, document_id: str) -> sqlite3.Row:
    row = _database(request).get(document_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Document not found.")
    return row


def _clean_upload_name(filename: str | None) -> str:
    name = Path(filename or "document.pdf").name
    name = "".join(ch for ch in name if ch.isprintable()).strip()
    return (name or "document.pdf")[:255]


@router.get("", response_model=list[DocumentSummary])
def list_documents(request: Request) -> list[DocumentSummary]:
    settings = _settings(request)
    return [document_summary(row, settings) for row in _database(request).list()]


@router.post("", response_model=DocumentDetail, status_code=status.HTTP_201_CREATED)
async def upload_document(request: Request, file: UploadFile = File(...)) -> DocumentDetail:
    settings = _settings(request)
    database = _database(request)
    filename = _clean_upload_name(file.filename)
    document_id = uuid.uuid4().hex
    folder = settings.documents_dir / document_id
    folder.mkdir(parents=True, exist_ok=False)
    temp_path = folder / "source.upload"

    total = 0
    try:
        with temp_path.open("wb") as output:
            while chunk := await file.read(1024 * 1024):
                total += len(chunk)
                if total > settings.max_upload_bytes:
                    raise HTTPException(
                        status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                        detail=f"PDF is larger than the {settings.max_upload_mb} MB limit.",
                    )
                output.write(chunk)
        await file.close()
        if total == 0:
            raise HTTPException(status_code=400, detail="The uploaded file is empty.")
        with temp_path.open("rb") as handle:
            if handle.read(5) != b"%PDF-":
                raise HTTPException(status_code=400, detail="The uploaded file is not a PDF.")
        source = folder / "source.pdf"
        temp_path.replace(source)
        try:
            page_count = inspect_pdf(source)
        except PdfError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        from ..splitting import default_split

        split = default_split(filename, page_count)
        row = database.create(
            document_id=document_id,
            original_filename=filename,
            page_count=page_count,
            size_bytes=total,
            split=split,
        )
        return document_detail(row, settings)
    except Exception:
        shutil.rmtree(folder, ignore_errors=True)
        raise


@router.get("/{document_id}", response_model=DocumentDetail)
def get_document(request: Request, document_id: str) -> DocumentDetail:
    row = _get_row(request, document_id)
    return document_detail(row, _settings(request))


@router.delete("/{document_id}", response_model=MessageResponse)
def delete_document(request: Request, document_id: str) -> MessageResponse:
    row = _get_row(request, document_id)
    if row["ocr_status"] in {"running", "queued"} or parse_stale_pages(row["ocr_stale_pages_json"]):
        raise HTTPException(
            status_code=409, detail="Wait for OCR to finish before deleting this document."
        )
    settings = _settings(request)
    shutil.rmtree(settings.documents_dir / document_id, ignore_errors=True)
    _database(request).delete(document_id)
    return MessageResponse(message="Document deleted.")


@router.post("/{document_id}/ocr", response_model=DocumentDetail, status_code=202)
def start_ocr(
    request: Request,
    document_id: str,
    payload: OcrStartRequest | None = None,
) -> DocumentDetail:
    row = _get_row(request, document_id)
    database = _database(request)
    settings = _settings(request)
    force = bool(payload and payload.force)
    ocr_status = row["ocr_status"]
    pending_pages = parse_stale_pages(row["ocr_stale_pages_json"])

    if ocr_status in {"running", "queued"}:
        raise HTTPException(status_code=409, detail="OCR is already running for this document.")
    if ocr_status == "done" and not force:
        raise HTTPException(
            status_code=409,
            detail="OCR is already complete. Use force=true to redo.",
        )
    if pending_pages and not force:
        raise HTTPException(
            status_code=409,
            detail="Page OCR is still updating. Wait for it to finish before retrying.",
        )

    if force:
        database.clear_ocr_artifacts(document_id)
    database.update(
        document_id,
        ocr_status="queued",
        ocr_error=None,
        ocr_message="Queued for OCR",
        ocr_finished_at=None,
        ocr_cancel_requested=0,
    )
    request.app.state.ocr_worker.enqueue(document_id)
    return document_detail(database.get(document_id), settings)


@router.post("/{document_id}/ocr/cancel", response_model=DocumentDetail)
def cancel_ocr(request: Request, document_id: str) -> DocumentDetail:
    row = _get_row(request, document_id)
    database = _database(request)
    settings = _settings(request)
    if row["ocr_status"] == "running":
        database.update(
            document_id,
            ocr_cancel_requested=1,
            ocr_message="Cancelling after the current page",
        )
    elif row["ocr_status"] == "queued":
        database.update(
            document_id,
            ocr_status="cancelled",
            ocr_error=None,
            ocr_message="OCR cancelled",
            ocr_finished_at=utc_now(),
        )
    else:
        raise HTTPException(status_code=409, detail="OCR is not running.")
    return document_detail(database.get(document_id), settings)


@router.get("/{document_id}/files/ocr.pdf")
def download_ocr_pdf(request: Request, document_id: str) -> FileResponse:
    row = _get_row(request, document_id)
    path = _settings(request).documents_dir / document_id / "ocr.pdf"
    if not path.exists():
        raise HTTPException(status_code=404, detail="The OCR PDF is not ready.")
    stem = Path(row["original_filename"]).stem
    return FileResponse(
        path,
        media_type="application/pdf",
        filename=f"{stem}-ocr.pdf",
    )


@router.get("/{document_id}/pages/{page_number}/thumbnail")
def page_thumbnail(request: Request, document_id: str, page_number: int) -> FileResponse:
    return _page_image(request, document_id, page_number, kind="thumbnail")


@router.get("/{document_id}/pages/{page_number}/preview")
def page_preview(request: Request, document_id: str, page_number: int) -> FileResponse:
    return _page_image(request, document_id, page_number, kind="preview")


@router.get("/{document_id}/pages/{page_number}/preview/detail")
def page_preview_detail(request: Request, document_id: str, page_number: int) -> Response:
    """Render the visible region of a page at up to 600 DPI for zoomed previews.

    ``x0``/``y0``/``x1``/``y1`` are fractions of the displayed (rotation-applied)
    page; ``w`` is the requested crop width in pixels.
    """
    base, rotation, _paths = _resolve_page_base(request, document_id, page_number)
    params = request.query_params
    fractions: dict[str, float] = {}
    for name in ("x0", "y0", "x1", "y1"):
        try:
            value = float(params.get(name))  # type: ignore[arg-type]
        except (TypeError, ValueError):
            raise HTTPException(
                status_code=422, detail=f"Parameter {name} must be a number."
            ) from None
        fractions[name] = max(0.0, min(1.0, value))
    if fractions["x1"] <= fractions["x0"] or fractions["y1"] <= fractions["y0"]:
        raise HTTPException(status_code=422, detail="Detail region is empty.")
    try:
        target_width = int(params.get("w", "1024"))
    except ValueError:
        raise HTTPException(status_code=422, detail="Parameter w must be an integer.") from None
    target_width = max(16, min(4096, target_width))
    try:
        jpeg = render_page_detail(
            base,
            page_number,
            clip_fraction=(
                fractions["x0"],
                fractions["y0"],
                fractions["x1"],
                fractions["y1"],
            ),
            target_width=target_width,
            rotation=rotation,
        )
    except PdfError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    return Response(
        content=jpeg,
        media_type="image/jpeg",
        headers={"Cache-Control": "no-cache"},
    )


def _resolve_page_base(
    request: Request, document_id: str, page_number: int
) -> tuple[Path, int, dict[str, Path]]:
    row = _get_row(request, document_id)
    if page_number < 1 or page_number > row["page_count"]:
        raise HTTPException(status_code=404, detail="Page not found.")
    settings = _settings(request)
    paths = document_paths(settings, document_id)
    base = paths["oriented"] if paths["oriented"].exists() else paths["source"]
    if not base.exists():
        raise HTTPException(status_code=404, detail="Source PDF not found.")
    rotation = parse_page_rotations(row["page_rotations_json"]).get(page_number, 0)
    return base, rotation, paths


def _page_image(request: Request, document_id: str, page_number: int, *, kind: str) -> FileResponse:
    settings = _settings(request)
    base, rotation, paths = _resolve_page_base(request, document_id, page_number)
    if kind == "preview":
        directory, width = paths["previews"], settings.preview_width
    else:
        # Optional ?w= bucket keeps large page cards crisp without forcing
        # every thumbnail to a high resolution; unknown widths use the default.
        bucket = request.query_params.get("w")
        try:
            bucket_width = int(bucket) if bucket is not None else None
        except ValueError:
            bucket_width = None
        if bucket_width in THUMBNAIL_WIDTH_BUCKETS:
            directory = paths["thumbnails"].with_name(f"thumbnails-{bucket_width}")
            width = bucket_width
        else:
            directory, width = paths["thumbnails"], settings.thumb_width
    output = directory / f"{page_number:05d}.jpg"
    if not output.exists():
        try:
            create_thumbnail(base, page_number, output, width=width, rotation=rotation)
        except PdfError as exc:
            raise HTTPException(status_code=500, detail=str(exc)) from exc
    return FileResponse(
        output,
        media_type="image/jpeg",
        headers={"Cache-Control": "no-cache"},
    )


@router.get("/{document_id}/pages/{page_number}/text", response_model=PageText)
def page_text(request: Request, document_id: str, page_number: int) -> PageText:
    row = _get_row(request, document_id)
    if page_number < 1 or page_number > row["page_count"]:
        raise HTTPException(status_code=404, detail="Page not found.")
    if row["ocr_status"] != "done":
        raise HTTPException(status_code=409, detail="Finish OCR before reading page text.")
    if page_number in parse_stale_pages(row["ocr_stale_pages_json"]):
        raise HTTPException(
            status_code=409,
            detail="OCR is still updating this page. Wait for it to finish.",
        )

    settings = _settings(request)
    payload = read_page_cache(page_cache_path(settings, document_id, page_number))
    if payload is None:
        raise HTTPException(status_code=404, detail="OCR text is not available for this page.")
    return _page_text_from_cache(payload, page_number)


def _page_text_from_cache(payload: dict, page_number: int) -> PageText:
    lines: list[PageTextLine] = []
    for item in payload.get("lines", []):
        if not isinstance(item, dict):
            continue
        text = str(item.get("text") or "").strip()
        if not text:
            continue
        try:
            score = float(item.get("score") or 0.0)
        except (TypeError, ValueError):
            score = 0.0
        box: list[float] = []
        raw_box = item.get("box")
        if isinstance(raw_box, list) and len(raw_box) == 4:
            try:
                box = [float(value) for value in raw_box]
            except (TypeError, ValueError):
                box = []
        lines.append(PageTextLine(text=text, score=score, box=box))

    def _dimension(name: str) -> int:
        try:
            return max(0, int(payload.get(name) or 0))
        except (TypeError, ValueError):
            return 0

    scores = [line.score for line in lines if line.score > 0]
    return PageText(
        page=page_number,
        engine=str(payload.get("engine") or ""),
        skipped=bool(payload.get("skipped")),
        image_width=_dimension("image_width"),
        image_height=_dimension("image_height"),
        lines=lines,
        average_score=round(sum(scores) / len(scores), 4) if scores else None,
    )


@router.post("/{document_id}/pages/rotate", response_model=DocumentDetail)
def rotate_pages(
    request: Request,
    document_id: str,
    payload: PageRotationBatch,
) -> DocumentDetail:
    row = _get_row(request, document_id)
    pages = sorted(set(payload.pages))
    for page in pages:
        if page < 1 or page > row["page_count"]:
            raise HTTPException(status_code=404, detail=f"Page {page} not found.")
    if row["ocr_status"] != "done":
        raise HTTPException(status_code=409, detail="Finish OCR before rotating pages.")

    pending = set(parse_stale_pages(row["ocr_stale_pages_json"]))
    blocked = [page for page in pages if page in pending]
    if blocked:
        label = ", ".join(str(page) for page in blocked)
        raise HTTPException(
            status_code=409,
            detail=(
                f"OCR is still updating page{'s' if len(blocked) != 1 else ''} {label}. "
                "Wait for it to finish."
            ),
        )

    database = _database(request)
    settings = _settings(request)
    folder = settings.documents_dir / document_id
    ocr_pdf = folder / "ocr.pdf"
    if not ocr_pdf.exists():
        raise HTTPException(status_code=409, detail="The OCR PDF is not ready.")

    rotations = parse_page_rotations(row["page_rotations_json"])
    previous = row["page_rotations_json"]
    changed: list[int] = []
    for page in pages:
        current = rotations.get(page, 0)
        if payload.mode == "reset":
            target = 0
        else:
            delta = 90 if payload.mode == "right" else 270
            target = (current + delta) % 360
        if target:
            rotations[page] = target
        else:
            rotations.pop(page, None)
        if target != current:
            changed.append(page)

    if not changed:
        return document_detail(database.get(document_id), settings)

    database.update(
        document_id,
        page_rotations_json=json.dumps({str(page): value for page, value in rotations.items()}),
    )

    paths = document_paths(settings, document_id)
    if paths["oriented"].exists():
        base = paths["oriented"]
    elif paths["stripped"].exists():
        base = paths["stripped"]
    else:
        base = paths["source"]
    try:
        apply_page_rotations(ocr_pdf, base, rotations)
    except PdfError as exc:
        database.update(document_id, page_rotations_json=previous)
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    for page in changed:
        for directory in [
            folder / "thumbnails",
            *thumbnail_bucket_directories(folder),
            folder / "previews",
        ]:
            (directory / f"{page:05d}.jpg").unlink(missing_ok=True)
        page_cache_path(settings, document_id, page).unlink(missing_ok=True)
        database.add_stale_page(document_id, page)
    request.app.state.ocr_worker.enqueue_pages(document_id, changed)
    return document_detail(database.get(document_id), settings)


@router.put("/{document_id}/pages/{page_number}/rotation", response_model=DocumentDetail)
def set_page_rotation(
    request: Request,
    document_id: str,
    page_number: int,
    payload: PageRotationUpdate,
) -> DocumentDetail:
    row = _get_row(request, document_id)
    if page_number < 1 or page_number > row["page_count"]:
        raise HTTPException(status_code=404, detail="Page not found.")
    if row["ocr_status"] != "done":
        raise HTTPException(status_code=409, detail="Finish OCR before rotating pages.")
    pending_pages = parse_stale_pages(row["ocr_stale_pages_json"])
    if page_number in pending_pages:
        raise HTTPException(
            status_code=409,
            detail="OCR is still updating this page. Wait for it to finish.",
        )
    rotation = int(payload.rotation) % 360
    if rotation not in {0, 90, 180, 270}:
        raise HTTPException(status_code=422, detail="Rotation must be 0, 90, 180 or 270 degrees.")

    database = _database(request)
    settings = _settings(request)
    folder = settings.documents_dir / document_id
    ocr_pdf = folder / "ocr.pdf"
    if not ocr_pdf.exists():
        raise HTTPException(status_code=409, detail="The OCR PDF is not ready.")

    rotations = parse_page_rotations(row["page_rotations_json"])
    previous = row["page_rotations_json"]
    if rotation:
        rotations[page_number] = rotation
    else:
        rotations.pop(page_number, None)
    database.update(
        document_id,
        page_rotations_json=json.dumps({str(page): value for page, value in rotations.items()}),
    )

    for directory in [
        folder / "thumbnails",
        *thumbnail_bucket_directories(folder),
        folder / "previews",
    ]:
        (directory / f"{page_number:05d}.jpg").unlink(missing_ok=True)

    paths = document_paths(settings, document_id)
    if paths["oriented"].exists():
        base = paths["oriented"]
    elif paths["stripped"].exists():
        base = paths["stripped"]
    else:
        base = paths["source"]
    try:
        apply_page_rotations(ocr_pdf, base, rotations)
    except PdfError as exc:
        database.update(document_id, page_rotations_json=previous)
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    (folder / "ocr_pages" / f"{page_number:05d}.json").unlink(missing_ok=True)
    (folder / "render.pdf").unlink(missing_ok=True)
    database.add_stale_page(document_id, page_number)
    request.app.state.ocr_worker.enqueue_page(document_id, page_number)
    return document_detail(database.get(document_id), settings)


@router.post("/{document_id}/pages/{page_number}/ocr", response_model=DocumentDetail)
def retry_page_ocr(
    request: Request,
    document_id: str,
    page_number: int,
) -> DocumentDetail:
    row = _get_row(request, document_id)
    if page_number < 1 or page_number > row["page_count"]:
        raise HTTPException(status_code=404, detail="Page not found.")
    if row["ocr_status"] != "done":
        raise HTTPException(status_code=409, detail="Finish OCR before refreshing a page.")
    settings = _settings(request)
    ocr_pdf = settings.documents_dir / document_id / "ocr.pdf"
    if not ocr_pdf.exists():
        raise HTTPException(status_code=409, detail="The OCR PDF is not ready.")

    database = _database(request)
    if page_number not in parse_stale_pages(row["ocr_stale_pages_json"]):
        database.add_stale_page(document_id, page_number)
        request.app.state.ocr_worker.enqueue_page(document_id, page_number)
    return document_detail(database.get(document_id), settings)


@router.put("/{document_id}/split", response_model=DocumentDetail)
def update_split(request: Request, document_id: str, payload: SplitUpdate) -> DocumentDetail:
    row = _get_row(request, document_id)
    database = _database(request)
    settings = _settings(request)
    try:
        split = normalize_split(payload, row["page_count"])
    except SplitValidationError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    database.set_split(document_id, split)
    return document_detail(database.get(document_id), settings)


@router.post("/{document_id}/split/import", response_model=SplitImportResponse)
def import_split(
    request: Request, document_id: str, payload: SplitImportRequest
) -> SplitImportResponse:
    row = _get_row(request, document_id)
    database = _database(request)
    settings = _settings(request)
    if len(payload.yaml) > 2_000_000:
        raise HTTPException(status_code=413, detail="YAML input is too large.")
    try:
        split, warnings = parse_split_yaml(
            payload.yaml,
            page_count=row["page_count"],
            source_filename=row["original_filename"],
        )
    except YamlImportError as exc:
        raise HTTPException(
            status_code=422,
            detail={"message": "Could not apply the YAML split.", "errors": exc.errors},
        ) from exc
    database.set_split(document_id, split)
    return SplitImportResponse(
        document=document_detail(database.get(document_id), settings),
        warnings=warnings,
    )


@router.get("/{document_id}/split.yaml")
def download_split_yaml(request: Request, document_id: str) -> Response:
    row = _get_row(request, document_id)
    split = split_from_row(row)
    content = dump_split_yaml(split, source_filename=row["original_filename"])
    filename = f"{Path(row['original_filename']).stem}-split.yaml"
    return Response(
        content=content,
        media_type="application/yaml",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename)}"},
    )


@router.get("/{document_id}/export.zip")
def export_zip(request: Request, document_id: str) -> FileResponse:
    row = _get_row(request, document_id)
    settings = _settings(request)
    split: SplitState = split_from_row(row)
    validation = validate_split(split, row["page_count"])
    if not validation.can_export:
        raise HTTPException(
            status_code=409,
            detail={
                "message": "The split is not ready to export.",
                "validation": validation.model_dump(),
            },
        )
    ocr_pdf = settings.documents_dir / document_id / "ocr.pdf"
    if not ocr_pdf.exists():
        raise HTTPException(status_code=409, detail="The OCR PDF is not ready.")
    try:
        zip_path = create_export_zip(
            settings=settings,
            ocr_pdf=ocr_pdf,
            split=split,
            source_filename=row["original_filename"],
            page_count=row["page_count"],
        )
    except PdfError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    filename = f"{Path(row['original_filename']).stem}-split.zip"
    return FileResponse(
        zip_path,
        media_type="application/zip",
        filename=filename,
        background=BackgroundTask(shutil.rmtree, zip_path.parent, True),
    )


@router.get("/{document_id}/segments/{segment_id}.pdf")
def download_segment(request: Request, document_id: str, segment_id: str) -> FileResponse:
    row = _get_row(request, document_id)
    settings = _settings(request)
    split = split_from_row(row)
    segment = next((item for item in split.documents if item.id == segment_id), None)
    if segment is None:
        raise HTTPException(status_code=404, detail="Subdocument not found.")
    if not segment.pages:
        raise HTTPException(status_code=409, detail="This subdocument has no pages.")
    ocr_pdf = settings.documents_dir / document_id / "ocr.pdf"
    if not ocr_pdf.exists():
        raise HTTPException(status_code=409, detail="The OCR PDF is not ready.")
    path = create_segment_pdf(
        settings=settings,
        ocr_pdf=ocr_pdf,
        segment=segment,
        source_filename=row["original_filename"],
    )
    filename = f"{safe_filename(segment.title, fallback='document')}.pdf"
    return FileResponse(
        path,
        media_type="application/pdf",
        filename=filename,
        background=BackgroundTask(shutil.rmtree, path.parent, True),
    )
