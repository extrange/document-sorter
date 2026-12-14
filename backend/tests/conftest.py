from __future__ import annotations

from pathlib import Path

import pymupdf as fitz
import pytest
from app.config import Settings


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
