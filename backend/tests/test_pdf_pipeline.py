from __future__ import annotations

from pathlib import Path

import pymupdf as fitz
from app.services.pdf import (
    add_text_layer,
    build_working_pdf,
    existing_text_pages,
    extract_text_by_page,
    inspect_pdf,
    replace_page_with_text_layer,
    slice_pdf,
    strip_text_layer,
    write_rotated_pdf,
)


def test_strip_and_add_searchable_text_layer(tmp_path: Path, sample_pdf: Path) -> None:
    stripped = tmp_path / "stripped.pdf"
    strategy = strip_text_layer(sample_pdf, stripped, dpi=150)
    assert strategy in {"ghostscript", "raster"}
    assert inspect_pdf(stripped) == 3
    assert not any(text.strip() for text in extract_text_by_page(stripped))

    pages_data = [
        {
            "image_width": 875,
            "image_height": 1240,
            "lines": [
                {
                    "text": "Invoice 42",
                    "score": 1.0,
                    "box": [60, 80, 600, 120],
                },
                {
                    "text": "福益貿易私人有限公司",
                    "score": 1.0,
                    "box": [60, 150, 700, 200],
                },
            ],
        }
        for _ in range(3)
    ]
    output = tmp_path / "ocr.pdf"
    stats = add_text_layer(stripped, output, pages_data, title="Sample")
    assert stats["inserted"] == 6
    text = "\n".join(extract_text_by_page(output))
    assert "Invoice 42" in text
    assert "福益貿易" in text
    document = fitz.open(output)
    try:
        assert [page.rotation for page in document] == [0, 0, 0]
    finally:
        document.close()


def test_rotated_copy_and_single_page_replacement(tmp_path: Path, sample_pdf: Path) -> None:
    rotated = tmp_path / "rotated.pdf"
    write_rotated_pdf(sample_pdf, rotated, {2: 90})
    document = fitz.open(rotated)
    try:
        assert [page.rotation for page in document] == [0, 90, 0]
        assert document[1].rect.width > document[1].rect.height
    finally:
        document.close()

    searchable = tmp_path / "searchable.pdf"
    add_text_layer(
        rotated,
        searchable,
        [
            {"image_width": 875, "image_height": 1240, "lines": []},
            {"image_width": 1240, "image_height": 875, "lines": []},
            {"image_width": 875, "image_height": 1240, "lines": []},
        ],
        title="Three pages",
    )

    page_data = {
        "image_width": 1240,
        "image_height": 875,
        "lines": [
            {
                "text": "Replacement page",
                "score": 1.0,
                "box": [60, 80, 600, 120],
            }
        ],
    }
    replace_page_with_text_layer(searchable, rotated, 2, page_data, rotation=0)
    document = fitz.open(searchable)
    try:
        assert [page.rotation for page in document] == [0, 90, 0]
        assert "Replacement page" in document[1].get_text()
    finally:
        document.close()


def test_slice_pdf_keeps_requested_order(tmp_path: Path, sample_pdf: Path) -> None:
    output = tmp_path / "slice.pdf"
    slice_pdf(
        sample_pdf,
        [3, 1],
        output,
        title="Slice",
        subject="Testing",
    )
    assert inspect_pdf(output) == 2
    text = "\n".join(extract_text_by_page(output))
    assert text.index("Invoice page 1") < text.index("Invoice page 3")


def test_existing_text_detection_ignores_hidden_ocr_scans(
    tmp_path: Path,
    sample_pdf: Path,
    scanned_pdf: Path,
) -> None:
    assert existing_text_pages(sample_pdf) == [1, 2, 3]
    assert existing_text_pages(scanned_pdf) == []

    hidden_ocr = tmp_path / "hidden-ocr-scan.pdf"
    document = fitz.open(scanned_pdf)
    try:
        for page in document:
            page.insert_text(
                (40, 40),
                "Invisible OCR text layer",
                fontsize=11,
                render_mode=3,
            )
        document.save(hidden_ocr)
    finally:
        document.close()

    assert existing_text_pages(hidden_ocr) == []


def test_build_working_pdf_preserves_original_text_pages(
    tmp_path: Path,
    sample_pdf: Path,
) -> None:
    working = tmp_path / "working.pdf"
    strategy = build_working_pdf(sample_pdf, working, [1, 3], dpi=150)
    assert strategy in {"ghostscript", "raster"}
    assert inspect_pdf(working) == 3
    text = extract_text_by_page(working)
    assert "Invoice page 1" in text[0]
    assert not text[1].strip()
    assert "Invoice page 3" in text[2]
