from __future__ import annotations

import shutil

from app.db import Database
from app.services.ocr_engine import MockOcrEngine, OcrPage
from app.services.ocr_pipeline import page_cache_path, run_ocr_job
from app.services.pdf import extract_text_by_page, inspect_pdf
from app.splitting import default_split


class FailOnSecondPageEngine:
    name = "failing mock"
    slug = "failing-mock"

    def __init__(self) -> None:
        self.mock = MockOcrEngine()

    def process(self, image_rgb, page_number: int) -> OcrPage:
        if page_number == 2:
            raise RuntimeError("simulated OCR interruption")
        return self.mock.process(image_rgb, page_number)


def test_resume_after_interrupted_ocr(settings, scanned_pdf, tmp_path) -> None:
    database = Database(settings)
    database.init()
    document_id = "resume-test"
    folder = settings.documents_dir / document_id
    folder.mkdir(parents=True)
    shutil.copy2(scanned_pdf, folder / "source.pdf")
    database.create(
        document_id=document_id,
        original_filename="sample.pdf",
        page_count=3,
        size_bytes=(folder / "source.pdf").stat().st_size,
        split=default_split("sample.pdf", 3),
    )
    database.update(document_id, ocr_status="running")

    run_ocr_job(
        database=database,
        settings=settings,
        document_id=document_id,
        engine=FailOnSecondPageEngine(),
    )
    row = database.get(document_id)
    assert row is not None
    assert row["ocr_status"] == "failed"
    assert page_cache_path(settings, document_id, 1).exists()
    assert not page_cache_path(settings, document_id, 2).exists()

    database.update(document_id, ocr_status="running", ocr_error=None)
    run_ocr_job(
        database=database,
        settings=settings,
        document_id=document_id,
        engine=MockOcrEngine(),
    )
    row = database.get(document_id)
    assert row is not None
    assert row["ocr_status"] == "done"
    assert row["ocr_pages_done"] == 3
    assert page_cache_path(settings, document_id, 2).exists()
    assert page_cache_path(settings, document_id, 3).exists()
    ocr_pdf = folder / "ocr.pdf"
    assert inspect_pdf(ocr_pdf) == 3
    text = "\n".join(extract_text_by_page(ocr_pdf))
    assert "Mock OCR text for page 1" in text
    assert "Mock OCR text for page 3" in text
    assert not any("simulated" in item for item in text)
