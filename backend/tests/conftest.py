from __future__ import annotations

import io
from pathlib import Path

import pymupdf as fitz
import pytest
from app.config import Settings
from PIL import Image, ImageDraw


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    return Settings(
        data_dir=tmp_path / "data",
        frontend_dist=tmp_path / "dist",
        ocr_engine="mock",
        ocr_dpi=150,
        gs_timeout_seconds=120,
    )


@pytest.fixture
def sample_pdf(tmp_path: Path) -> Path:
    path = tmp_path / "sample.pdf"
    document = fitz.open()
    for index in range(3):
        page = document.new_page(width=420, height=595)
        page.insert_text((40, 70), f"Invoice page {index + 1}", fontsize=20)
        page.insert_text((40, 105), "Supplier: Example Pte Ltd", fontsize=11)
        page.insert_text((40, 125), "Total: SGD 123.45", fontsize=11)
    document.save(path)
    document.close()
    return path


@pytest.fixture
def scanned_pdf(tmp_path: Path) -> Path:
    """A scan-like PDF with no text layer, only page images."""
    path = tmp_path / "scanned.pdf"
    document = fitz.open()
    for index in range(3):
        image = Image.new("RGB", (840, 1190), "white")
        draw = ImageDraw.Draw(image)
        draw.text((80, 120), f"Invoice page {index + 1}", fill="black")
        draw.text((80, 180), "Supplier: Example Pte Ltd", fill="black")
        draw.text((80, 220), "Total: SGD 123.45", fill="black")
        buffer = io.BytesIO()
        image.save(buffer, format="JPEG", quality=90)
        page = document.new_page(width=420, height=595)
        page.insert_image(page.rect, stream=buffer.getvalue())
    document.save(path)
    document.close()
    return path
