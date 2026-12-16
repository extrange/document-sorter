from __future__ import annotations

import io
import logging
import shutil
import subprocess
import time
import uuid
from pathlib import Path

import pymupdf as fitz
from PIL import Image

logger = logging.getLogger(__name__)


class PdfError(RuntimeError):
    pass


def open_pdf(path: Path) -> fitz.Document:
    try:
        document = fitz.open(path)
    except Exception as exc:  # pragma: no cover - depends on malformed files
        raise PdfError(f"Could not open PDF: {exc}") from exc
    if document.needs_pass:
        document.close()
        raise PdfError("This PDF is password protected. Remove the password and try again.")
    if document.page_count < 1:
        document.close()
        raise PdfError("The PDF contains no pages.")
    return document


def inspect_pdf(path: Path) -> int:
    document = open_pdf(path)
    try:
        return document.page_count
    finally:
        document.close()


def _has_text(path: Path) -> bool:
    document = open_pdf(path)
    try:
        if document.page_count < 1:
            return False
        return any(page.get_text("text").strip() for page in document)
    finally:
        document.close()


def _visible_text_chars(page: fitz.Page) -> int:
    """Count characters drawn as visible fill or stroke text."""
    total = 0
    for span in page.get_texttrace():
        if span.get("type") not in {0, 1}:
            continue
        total += len(span.get("chars") or ())
    return total


def _image_coverage(page: fitz.Page) -> float:
    """Estimate how much of the page is covered by displayed images."""
    page_area = abs(page.rect)
    if page_area <= 0:
        return 0.0
    covered = 0.0
    for info in page.get_image_info():
        try:
            rect = fitz.Rect(info["bbox"]) & page.rect
        except (KeyError, TypeError, ValueError):
            continue
        covered += max(0.0, abs(rect))
    return min(1.0, covered / page_area)


def page_has_existing_text(
    page: fitz.Page,
    *,
    visible_min_chars: int = 20,
    scan_image_coverage: float = 0.35,
) -> bool:
    """Return whether a page already carries real, visible text.

    Pages that are just scans with a hidden OCR layer should keep going through
    OCR. A text layer is enough when the page is not backed by a full-page scan,
    which also covers digitally generated pages whose text is vector outlines.
    """
    if not page.get_text("text").strip():
        return False
    if _visible_text_chars(page) >= max(1, visible_min_chars):
        return True
    return _image_coverage(page) < scan_image_coverage


def existing_text_pages(
    path: Path,
    *,
    visible_min_chars: int = 20,
    scan_image_coverage: float = 0.35,
) -> list[int]:
    """Return 1-based page numbers that already contain visible text."""
    document = open_pdf(path)
    try:
        return [
            index + 1
            for index, page in enumerate(document)
            if page_has_existing_text(
                page,
                visible_min_chars=visible_min_chars,
                scan_image_coverage=scan_image_coverage,
            )
        ]
    finally:
        document.close()


def build_working_pdf(
    source: Path,
    target: Path,
    preserve_pages: list[int],
    *,
    dpi: int = 300,
    timeout: int = 1800,
) -> str:
    """Create the text-stripped working copy, keeping selected pages intact.

    ``preserve_pages`` are 1-based pages whose original content and text layer
    must survive. Returns the stripping strategy, or ``preserved`` when every
    page was kept.
    """
    source_pages = inspect_pdf(source)
    preserved = sorted({int(page) for page in preserve_pages if 1 <= int(page) <= source_pages})
    target.parent.mkdir(parents=True, exist_ok=True)

    if not preserved:
        return strip_text_layer(source, target, dpi=dpi, timeout=timeout)

    if len(preserved) == source_pages:
        temp = target.with_name(f"{target.stem}.tmp{target.suffix}")
        shutil.copy2(source, temp)
        temp.replace(target)
        return "preserved"

    stripped_temp = target.with_name(f"{target.stem}.textless.tmp.pdf")
    stripped_temp.unlink(missing_ok=True)
    try:
        strategy = strip_text_layer(source, stripped_temp, dpi=dpi, timeout=timeout)
        source_document = open_pdf(source)
        output = open_pdf(stripped_temp)
        try:
            for page_number in preserved:
                index = page_number - 1
                output.delete_page(index)
                output.insert_pdf(
                    source_document,
                    from_page=index,
                    to_page=index,
                    start_at=index,
                )
            temp = target.with_name(f"{target.stem}.tmp{target.suffix}")
            output.save(temp, garbage=3, deflate=True)
            temp.replace(target)
        finally:
            output.close()
            source_document.close()
        return strategy
    finally:
        stripped_temp.unlink(missing_ok=True)


def _run_ghostscript_strip(source: Path, target: Path, timeout: int) -> None:
    executable = shutil.which("gs")
    if not executable:
        raise PdfError("Ghostscript (gs) is required to strip the PDF text layer.")
    command = [
        executable,
        "-q",
        "-dNOPAUSE",
        "-dBATCH",
        "-dSAFER",
        "-sDEVICE=pdfwrite",
        "-dCompatibilityLevel=1.7",
        "-dPDFSETTINGS=/prepress",
        "-dFILTERTEXT",
        "-dPassThroughJPEGImages=true",
        f"-sOutputFile={target}",
        str(source),
    ]
    try:
        result = subprocess.run(
            command,
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
    except subprocess.TimeoutExpired as exc:
        raise PdfError("Timed out while stripping the PDF text layer.") from exc
    if result.returncode != 0 or not target.exists():
        detail = (result.stderr or result.stdout or "unknown Ghostscript error").strip()
        raise PdfError(f"Ghostscript could not strip the text layer: {detail[-1000:]}")


def _rasterize_without_text(source: Path, target: Path, dpi: int) -> None:
    source_doc = open_pdf(source)
    output = fitz.open()
    try:
        for page in source_doc:
            pixmap = page.get_pixmap(dpi=dpi, alpha=False, colorspace=fitz.csRGB)
            width_pt = pixmap.width * 72.0 / dpi
            height_pt = pixmap.height * 72.0 / dpi
            new_page = output.new_page(width=width_pt, height=height_pt)
            image_bytes = pixmap.tobytes("jpeg", jpg_quality=92)
            new_page.insert_image(new_page.rect, stream=image_bytes)
        output.save(target, garbage=3, deflate=True)
    finally:
        output.close()
        source_doc.close()


def strip_text_layer(
    source: Path,
    target: Path,
    *,
    dpi: int = 300,
    timeout: int = 1800,
) -> str:
    """Create a text-free copy of *source*, preserving pages and images where possible.

    Returns the strategy used: ``ghostscript`` or ``raster``.
    """
    target.parent.mkdir(parents=True, exist_ok=True)
    source_pages = inspect_pdf(source)
    temp = target.with_name(f"{target.stem}.tmp{target.suffix}")
    temp.unlink(missing_ok=True)
    strategy = "ghostscript"
    try:
        _run_ghostscript_strip(source, temp, timeout)
        stripped_pages = inspect_pdf(temp)
        if stripped_pages != source_pages:
            raise PdfError(
                f"Text stripping changed the page count ({source_pages} -> {stripped_pages})."
            )
        if _has_text(temp):
            raise PdfError("Text remained after stripping the PDF text layer.")
    except Exception as exc:
        logger.warning("Ghostscript text stripping failed; using raster fallback: %s", exc)
        temp.unlink(missing_ok=True)
        _rasterize_without_text(source, temp, dpi)
        strategy = "raster"
        if _has_text(temp):
            temp.unlink(missing_ok=True)
            raise PdfError("Could not produce a text-free PDF.") from exc

    temp.replace(target)
    return strategy


def render_page(path: Path, page_number: int, *, dpi: int) -> fitz.Pixmap:
    """Render a 1-based page number to an RGB pixmap."""
    document = open_pdf(path)
    try:
        if page_number < 1 or page_number > document.page_count:
            raise PdfError(f"Page {page_number} is outside the document.")
        page = document.load_page(page_number - 1)
        return page.get_pixmap(dpi=dpi, alpha=False, colorspace=fitz.csRGB)
    finally:
        document.close()


def write_oriented_pdf(
    source: Path,
    target: Path,
    page_angles: dict[int, int],
) -> None:
    """Copy *source* to *target*, correcting page rotation.

    ``page_angles`` maps 1-based page numbers to the clockwise rotation the
    rendered page currently appears to have. The page's ``/Rotate`` value is
    adjusted to cancel it, so the page renders upright.
    """
    source_doc = open_pdf(source)
    output = fitz.open()
    try:
        output.insert_pdf(source_doc)
        for index, page in enumerate(output):
            angle = int(page_angles.get(index + 1, 0)) % 360
            if angle not in {90, 180, 270}:
                continue
            page.set_rotation((page.rotation - angle) % 360)
        target.parent.mkdir(parents=True, exist_ok=True)
        temp = target.with_name(f"{target.stem}.tmp{target.suffix}")
        output.save(temp, garbage=3, deflate=True)
        temp.replace(target)
    finally:
        output.close()
        source_doc.close()


def write_rotated_pdf(
    source: Path,
    target: Path,
    page_rotations: dict[int, int],
) -> None:
    """Copy *source* to *target*, adding the manual clockwise rotations."""
    source_doc = open_pdf(source)
    output = fitz.open()
    try:
        output.insert_pdf(source_doc)
        for index, page in enumerate(output):
            rotation = int(page_rotations.get(index + 1, 0)) % 360
            if rotation in {90, 180, 270}:
                page.set_rotation((page.rotation + rotation) % 360)
        target.parent.mkdir(parents=True, exist_ok=True)
        temp = target.with_name(f"{target.stem}.tmp{target.suffix}")
        output.save(temp, garbage=3, deflate=True)
        temp.replace(target)
    finally:
        output.close()
        source_doc.close()


def _metadata_for(document: fitz.Document) -> dict[str, str]:
    current = document.metadata or {}
    keys = (
        "title",
        "author",
        "subject",
        "keywords",
        "creator",
        "producer",
        "creationDate",
        "modDate",
    )
    return {key: current.get(key, "") or "" for key in keys}


def _needs_cjk_font(text: str) -> bool:
    try:
        text.encode("latin-1")
        return False
    except UnicodeEncodeError:
        return True


def _fit_font_size(text: str, fontname: str, box_width: float, box_height: float) -> float:
    height_size = max(1.0, box_height * 0.82)
    try:
        unit_width = fitz.get_text_length(text, fontname=fontname, fontsize=1)
    except Exception:
        return min(height_size, 24.0)
    if unit_width <= 0.01:
        return min(height_size, 24.0)
    width_size = max(1.0, box_width * 0.97 / unit_width)
    return max(1.0, min(height_size, width_size, 48.0))


def _insert_page_text(page: fitz.Page, page_data: dict) -> tuple[int, int]:
    """Insert invisible OCR lines into one page using pixel-space boxes."""
    rect = page.rect
    image_width = float(page_data.get("image_width") or 1)
    image_height = float(page_data.get("image_height") or 1)
    scale_x = rect.width / image_width
    scale_y = rect.height / image_height

    inserted = 0
    skipped = 0
    for line in page_data.get("lines", []):
        text = str(line.get("text") or "").strip()
        box = line.get("box")
        if not text or not isinstance(box, list) or len(box) != 4:
            skipped += 1
            continue
        try:
            x0, y0, x1, y1 = (float(value) for value in box)
        except (TypeError, ValueError):
            skipped += 1
            continue
        x0_pt = max(0.0, min(rect.width, x0 * scale_x))
        x1_pt = max(0.0, min(rect.width, x1 * scale_x))
        y0_pt = max(0.0, min(rect.height, y0 * scale_y))
        y1_pt = max(0.0, min(rect.height, y1 * scale_y))
        box_width = max(0.5, x1_pt - x0_pt)
        box_height = max(0.5, y1_pt - y0_pt)
        fontname = "china-s" if _needs_cjk_font(text) else "helv"
        fontsize = _fit_font_size(text, fontname, box_width, box_height)
        baseline = min(rect.height - 0.5, y1_pt - fontsize * 0.12)
        try:
            page.insert_text(
                fitz.Point(x0_pt, baseline),
                text,
                fontname=fontname,
                fontsize=fontsize,
                color=(0, 0, 0),
                render_mode=3,
                overlay=True,
            )
            inserted += 1
        except Exception:
            skipped += 1
    return inserted, skipped


def add_text_layer(
    stripped_path: Path,
    output_path: Path,
    pages_data: list[dict],
    *,
    title: str,
) -> dict[str, int]:
    """Add invisible OCR text to a stripped PDF using pixel-space line boxes."""
    document = open_pdf(stripped_path)
    if len(pages_data) != document.page_count:
        document.close()
        raise PdfError("OCR page data does not match the PDF page count.")

    inserted = 0
    skipped = 0
    try:
        for index, page_data in enumerate(pages_data):
            page = document.load_page(index)
            page_inserted, page_skipped = _insert_page_text(page, page_data)
            inserted += page_inserted
            skipped += page_skipped

        metadata = _metadata_for(document)
        metadata.update(
            {
                "title": title,
                "subject": "Searchable OCR text layer generated with PP-OCRv6 medium",
                "creator": "Document Sorter",
                "producer": "Document Sorter / PP-OCRv6",
            }
        )
        document.set_metadata(metadata)
        temp = output_path.with_name(f"{output_path.stem}.tmp{output_path.suffix}")
        document.save(temp, garbage=3, deflate=True)
        temp.replace(output_path)
    finally:
        document.close()

    return {"inserted": inserted, "skipped": skipped}


def _persist_document(document: fitz.Document, target: Path, *, force_full: bool = False) -> str:
    """Save *document* (opened from *target*) back to *target*; return the save mode.

    Incremental saves append only the changed objects, which turns a
    rotation or page replacement on a large scanned PDF from a full
    garbage-collected rewrite into a small append. Falls back to a
    compacting full save when incremental saving is unavailable or
    *force_full* requests compaction of accumulated appends.
    """
    if not force_full and document.can_save_incrementally():
        document.saveIncr()
        return "incremental"
    temp = target.with_name(f"{target.stem}.tmp{target.suffix}")
    document.save(temp, garbage=3, deflate=True)
    temp.replace(target)
    return "full"


def _needs_compaction(target: Path, base: Path) -> bool:
    """Whether incremental appends have bloated *target* well past its base size."""
    try:
        target_size = target.stat().st_size
        base_size = base.stat().st_size
    except OSError:
        return False
    return target_size > base_size * 1.25 + 10_000_000


def _build_replacement_page(
    base_document: fitz.Document,
    page_number: int,
    page_data: dict,
    rotation: int = 0,
) -> fitz.Document:
    """Build a one-page document holding *page_number* from *base_document*.

    The caller owns the returned document and must close it.
    """
    index = page_number - 1
    if page_number > base_document.page_count:
        raise PdfError(f"Page {page_number} is outside the document.")
    page_document = fitz.open()
    try:
        page_document.insert_pdf(base_document, from_page=index, to_page=index)
        page = page_document.load_page(0)
        rotation = int(rotation or 0) % 360
        if rotation in {90, 180, 270}:
            page.set_rotation((page.rotation + rotation) % 360)
        _insert_page_text(page, page_data)
    except Exception:
        page_document.close()
        raise
    return page_document


def replace_page_with_text_layer(
    ocr_path: Path,
    base_path: Path,
    page_number: int,
    page_data: dict,
    *,
    rotation: int = 0,
) -> None:
    """Replace one page of *ocr_path* with a fresh rotated searchable page."""
    if page_number < 1:
        raise PdfError(f"Page {page_number} is outside the document.")
    index = page_number - 1
    started = time.perf_counter()
    base_document = open_pdf(base_path)
    try:
        replacement = _build_replacement_page(base_document, page_number, page_data, rotation)
    finally:
        base_document.close()

    document = open_pdf(ocr_path)
    try:
        try:
            if page_number > document.page_count:
                raise PdfError(f"Page {page_number} is outside the document.")
            document.delete_page(index)
            document.insert_pdf(replacement, from_page=0, to_page=0, start_at=index)
            mode = _persist_document(
                document,
                ocr_path,
                force_full=_needs_compaction(ocr_path, base_path),
            )
        finally:
            replacement.close()
    finally:
        document.close()
    logger.info(
        "Replaced page %s in %s (%s save, %.2fs)",
        page_number,
        ocr_path,
        mode,
        time.perf_counter() - started,
    )


def replace_pages_with_text_layers(
    ocr_path: Path,
    base_path: Path,
    replacements: dict[int, dict],
    rotations: dict[int, int] | None = None,
) -> None:
    """Replace several pages of *ocr_path* in a single save.

    Batch page repairs OCR every page first and persists them together, so
    rotating N pages costs one incremental append (or one compacting
    rewrite) instead of N full-document saves.
    """
    if not replacements:
        return
    rotations = rotations or {}
    started = time.perf_counter()
    base_document = open_pdf(base_path)
    try:
        document = open_pdf(ocr_path)
        try:
            if base_document.page_count != document.page_count:
                raise PdfError("The replacement base and target PDFs have different page counts.")
            for page_number in sorted(replacements):
                if page_number < 1 or page_number > document.page_count:
                    raise PdfError(f"Page {page_number} is outside the document.")
                payload = replacements[page_number]
                rotation = rotations.get(page_number, payload.get("rotation", 0))
                replacement = _build_replacement_page(
                    base_document,
                    page_number,
                    payload,
                    int(rotation or 0),
                )
                try:
                    document.delete_page(page_number - 1)
                    document.insert_pdf(
                        replacement,
                        from_page=0,
                        to_page=0,
                        start_at=page_number - 1,
                    )
                finally:
                    replacement.close()
            mode = _persist_document(
                document,
                ocr_path,
                force_full=_needs_compaction(ocr_path, base_path),
            )
        finally:
            document.close()
    finally:
        base_document.close()
    logger.info(
        "Replaced %s pages in %s (%s save, %.2fs)",
        len(replacements),
        ocr_path,
        mode,
        time.perf_counter() - started,
    )


def apply_page_rotations(
    target: Path,
    base: Path,
    page_rotations: dict[int, int],
) -> None:
    """Rewrite *target* page rotations relative to *base* clockwise turns.

    Manual rotations are deltas on top of the base orientation, so applying the
    same map repeatedly is deterministic instead of cumulative. Only the
    changed ``/Rotate`` entries are persisted, as an incremental append, so
    this stays cheap even on very large scanned documents.
    """
    started = time.perf_counter()
    base_document = open_pdf(base)
    document = open_pdf(target)
    changed = 0
    mode = "skipped"
    try:
        if base_document.page_count != document.page_count:
            raise PdfError("The rotation base and target PDFs have different page counts.")
        for index, page in enumerate(document):
            rotation = int(page_rotations.get(index + 1, 0)) % 360
            if rotation not in {90, 180, 270}:
                rotation = 0
            expected = (base_document[index].rotation + rotation) % 360
            if page.rotation != expected:
                page.set_rotation(expected)
                changed += 1
        if changed:
            mode = _persist_document(document, target)
    finally:
        document.close()
        base_document.close()
    logger.info(
        "Applied page rotations to %s (%s changed, %s save, %.2fs)",
        target,
        changed,
        mode,
        time.perf_counter() - started,
    )


def extract_text_by_page(path: Path) -> list[str]:
    document = open_pdf(path)
    try:
        return [page.get_text("text") for page in document]
    finally:
        document.close()


THUMBNAIL_WIDTH_BUCKETS = (256, 512, 1024, 2048)


def thumbnail_bucket_directories(root: Path) -> list[Path]:
    """Per-width thumbnail caches alongside the default ``thumbnails`` directory."""
    return [root / f"thumbnails-{width}" for width in THUMBNAIL_WIDTH_BUCKETS]


def create_thumbnail(
    source: Path,
    page_number: int,
    output_path: Path,
    *,
    width: int,
    quality: int = 82,
    rotation: int = 0,
) -> None:
    document = open_pdf(source)
    try:
        if page_number < 1 or page_number > document.page_count:
            raise PdfError(f"Page {page_number} is outside the document.")
        page = document.load_page(page_number - 1)
        rotation = rotation % 360
        if rotation in {90, 180, 270}:
            page.set_rotation((page.rotation + rotation) % 360)
        scale = max(0.05, min(4.0, width / page.rect.width))
        pixmap = page.get_pixmap(
            matrix=fitz.Matrix(scale, scale),
            alpha=False,
            colorspace=fitz.csRGB,
        )
        image = Image.frombytes("RGB", (pixmap.width, pixmap.height), pixmap.samples)
        output_path.parent.mkdir(parents=True, exist_ok=True)
        temp = output_path.with_name(f"{output_path.stem}.{uuid.uuid4().hex}.tmp.jpg")
        image.save(temp, format="JPEG", quality=quality, optimize=True)
        temp.replace(output_path)
    finally:
        document.close()


PREVIEW_DETAIL_MAX_DPI = 600
_PREVIEW_DETAIL_MAX_SCALE = PREVIEW_DETAIL_MAX_DPI / 72
_PREVIEW_DETAIL_MAX_PIXELS = 24_000_000


def render_page_detail(
    source: Path,
    page_number: int,
    *,
    clip_fraction: tuple[float, float, float, float],
    target_width: int,
    rotation: int = 0,
    quality: int = 88,
) -> bytes:
    """Render a normalized region of a page (fractions of the displayed,
    rotation-applied page) at up to 600 DPI for the zoomed preview modal."""
    x0_fraction, y0_fraction, x1_fraction, y1_fraction = clip_fraction
    document = open_pdf(source)
    try:
        if page_number < 1 or page_number > document.page_count:
            raise PdfError(f"Page {page_number} is outside the document.")
        page = document.load_page(page_number - 1)
        rotation = rotation % 360
        if rotation in {90, 180, 270}:
            page.set_rotation((page.rotation + rotation) % 360)
        rect = page.rect
        clip = fitz.Rect(
            rect.x0 + x0_fraction * rect.width,
            rect.y0 + y0_fraction * rect.height,
            rect.x0 + x1_fraction * rect.width,
            rect.y0 + y1_fraction * rect.height,
        )
        if clip.width <= 0 or clip.height <= 0:
            raise PdfError("Detail region is empty.")
        scale = max(0.05, min(_PREVIEW_DETAIL_MAX_SCALE, target_width / clip.width))
        pixels = clip.width * scale * clip.height * scale
        if pixels > _PREVIEW_DETAIL_MAX_PIXELS:
            scale *= (_PREVIEW_DETAIL_MAX_PIXELS / pixels) ** 0.5
        pixmap = page.get_pixmap(
            matrix=fitz.Matrix(scale, scale),
            clip=clip,
            alpha=False,
            colorspace=fitz.csRGB,
        )
        image = Image.frombytes("RGB", (pixmap.width, pixmap.height), pixmap.samples)
        buffer = io.BytesIO()
        image.save(buffer, format="JPEG", quality=quality, optimize=True)
        return buffer.getvalue()
    finally:
        document.close()


def slice_pdf(
    source: Path,
    pages: list[int],
    output_path: Path,
    *,
    title: str,
    subject: str,
) -> None:
    if not pages:
        raise PdfError("Cannot create a PDF from an empty page list.")
    source_doc = open_pdf(source)
    output = fitz.open()
    try:
        for page_number in sorted(set(pages)):
            if page_number < 1 or page_number > source_doc.page_count:
                raise PdfError(f"Page {page_number} is outside the document.")
            output.insert_pdf(source_doc, from_page=page_number - 1, to_page=page_number - 1)
        metadata = _metadata_for(output)
        metadata.update({"title": title, "subject": subject, "creator": "Document Sorter"})
        output.set_metadata(metadata)
        output_path.parent.mkdir(parents=True, exist_ok=True)
        temp = output_path.with_name(f"{output_path.stem}.tmp{output_path.suffix}")
        output.save(temp, garbage=3, deflate=True)
        temp.replace(output_path)
    finally:
        output.close()
        source_doc.close()
