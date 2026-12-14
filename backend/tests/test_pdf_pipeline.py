from __future__ import annotations

from pathlib import Path

import pymupdf as fitz
from app.services.pdf import (
    add_text_layer,
    extract_text_by_page,
    inspect_pdf,
    slice_pdf,
    strip_text_layer,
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
    stats = add_text_layer(
        stripped,
        output,
        pages_data,
        title="Sample",
        page_rotations={2: 90},
    )
    assert stats["inserted"] == 6
    text = "\n".join(extract_text_by_page(output))
    assert "Invoice 42" in text
    assert "福益貿易" in text
    document = fitz.open(output)
    try:
        assert [page.rotation for page in document] == [0, 90, 0]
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
