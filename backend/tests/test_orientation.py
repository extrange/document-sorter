from __future__ import annotations

import json
import shutil
import sqlite3

import pymupdf as fitz
from app.db import Database
from app.services.ocr_engine import MockOcrEngine
from app.services.ocr_pipeline import page_cache_path, run_ocr_job, run_page_ocr
from app.splitting import default_split


class FakeOrientationDetector:
    def __init__(self, angles: dict[int, int], score: float = 0.99) -> None:
        self.angles = angles
        self.score = score

    def detect(self, image_rgb, page_number: int) -> tuple[int, float]:
        return self.angles.get(page_number, 0), self.score


class RecordingEngine:
    name = "recording mock"
    slug = "recording-mock"

    def __init__(self) -> None:
        self.mock = MockOcrEngine()
        self.pages: list[int] = []
        self.sizes: dict[int, tuple[int, int]] = {}

    def process(self, image_rgb, page_number: int):
        self.pages.append(page_number)
        self.sizes[page_number] = image_rgb.shape[:2]
        return self.mock.process(image_rgb, page_number)


class FailingEngine:
    name = "failing mock"
    slug = "failing-mock"

    def process(self, image_rgb, page_number: int):
        raise RuntimeError("simulated page OCR failure")


def _prepare_document(settings, sample_pdf, document_id: str) -> Database:
    database = Database(settings)
    database.init()
    folder = settings.documents_dir / document_id
    folder.mkdir(parents=True)
    shutil.copy2(sample_pdf, folder / "source.pdf")
    database.create(
        document_id=document_id,
        original_filename="sample.pdf",
        page_count=3,
        size_bytes=(folder / "source.pdf").stat().st_size,
        split=default_split("sample.pdf", 3),
    )
    database.update(document_id, ocr_status="running")
    return database


def test_auto_orientation_builds_upright_pdf(settings, sample_pdf) -> None:
    document_id = "orientation-test"
    database = _prepare_document(settings, sample_pdf, document_id)
    folder = settings.documents_dir / document_id

    run_ocr_job(
        database=database,
        settings=settings,
        document_id=document_id,
        engine=MockOcrEngine(),
        orientation_detector=FakeOrientationDetector({2: 90, 3: 180}),
    )

    row = database.get(document_id)
    assert row is not None
    assert row["ocr_status"] == "done"
    assert "2 pages reoriented" in row["ocr_message"]

    oriented = fitz.open(folder / "oriented.pdf")
    try:
        assert [page.rotation for page in oriented] == [0, 270, 180]
        assert oriented[1].rect.width > oriented[1].rect.height
        assert oriented[2].rect.width < oriented[2].rect.height
    finally:
        oriented.close()

    payload = json.loads((folder / "orientation.json").read_text())
    assert payload["rotated"] == 2
    assert payload["pages"][1]["angle"] == 90
    assert payload["pages"][1]["applied"] is True

    ocr_pdf = fitz.open(folder / "ocr.pdf")
    try:
        assert "Mock OCR text for page 2" in ocr_pdf[1].get_text()
        assert ocr_pdf[1].rect.width > ocr_pdf[1].rect.height
    finally:
        ocr_pdf.close()


def test_low_confidence_orientation_is_left_untouched(settings, sample_pdf) -> None:
    document_id = "orientation-low-confidence"
    database = _prepare_document(settings, sample_pdf, document_id)
    folder = settings.documents_dir / document_id

    run_ocr_job(
        database=database,
        settings=settings,
        document_id=document_id,
        engine=MockOcrEngine(),
        orientation_detector=FakeOrientationDetector({1: 90, 2: 90, 3: 90}, score=0.5),
    )

    row = database.get(document_id)
    assert row is not None
    assert row["ocr_status"] == "done"
    assert not (folder / "oriented.pdf").exists()
    payload = json.loads((folder / "orientation.json").read_text())
    assert payload["rotated"] == 0
    assert all(not page["applied"] for page in payload["pages"])

    ocr_pdf = fitz.open(folder / "ocr.pdf")
    try:
        assert [page.rotation for page in ocr_pdf] == [0, 0, 0]
    finally:
        ocr_pdf.close()


def test_full_ocr_applies_manual_rotation_before_recognition(settings, sample_pdf) -> None:
    document_id = "manual-rotation-full"
    database = _prepare_document(settings, sample_pdf, document_id)
    database.update(document_id, page_rotations_json='{"2": 90}')
    folder = settings.documents_dir / document_id
    engine = RecordingEngine()

    run_ocr_job(
        database=database,
        settings=settings,
        document_id=document_id,
        engine=engine,
        orientation_detector=FakeOrientationDetector({}),
    )

    assert engine.sizes[1][1] < engine.sizes[1][0]
    assert engine.sizes[2][1] > engine.sizes[2][0]
    assert (folder / "render.pdf").exists()

    ocr_pdf = fitz.open(folder / "ocr.pdf")
    try:
        assert [page.rotation for page in ocr_pdf] == [0, 90, 0]
        assert "Mock OCR text for page 2" in ocr_pdf[1].get_text()
    finally:
        ocr_pdf.close()


def test_page_ocr_replaces_only_the_requested_page(settings, sample_pdf) -> None:
    document_id = "page-ocr"
    database = _prepare_document(settings, sample_pdf, document_id)
    folder = settings.documents_dir / document_id
    run_ocr_job(
        database=database,
        settings=settings,
        document_id=document_id,
        engine=MockOcrEngine(),
        orientation_detector=FakeOrientationDetector({}),
    )

    database.update(document_id, page_rotations_json='{"2": 90}')
    database.add_stale_page(document_id, 2)
    engine = RecordingEngine()
    run_page_ocr(
        database=database,
        settings=settings,
        document_id=document_id,
        page_number=2,
        engine=engine,
    )

    row = database.get(document_id)
    assert row is not None
    assert engine.pages == [2]
    assert engine.sizes[2][1] > engine.sizes[2][0]
    assert json.loads(row["ocr_stale_pages_json"]) == []
    assert json.loads(row["ocr_page_errors_json"]) == {}

    cache = json.loads(page_cache_path(settings, document_id, 2).read_text())
    assert cache["rotation"] == 90

    ocr_pdf = fitz.open(folder / "ocr.pdf")
    try:
        assert [page.rotation for page in ocr_pdf] == [0, 90, 0]
        assert "Mock OCR text for page 2" in ocr_pdf[1].get_text()
        assert "Mock OCR text for page 1" in ocr_pdf[0].get_text()
        assert "Mock OCR text for page 3" in ocr_pdf[2].get_text()
    finally:
        ocr_pdf.close()


def test_page_ocr_failure_is_reported_and_retryable(settings, sample_pdf) -> None:
    document_id = "page-ocr-failure"
    database = _prepare_document(settings, sample_pdf, document_id)
    run_ocr_job(
        database=database,
        settings=settings,
        document_id=document_id,
        engine=MockOcrEngine(),
        orientation_detector=FakeOrientationDetector({}),
    )

    database.add_stale_page(document_id, 1)
    run_page_ocr(
        database=database,
        settings=settings,
        document_id=document_id,
        page_number=1,
        engine=FailingEngine(),
    )
    row = database.get(document_id)
    assert row is not None
    assert json.loads(row["ocr_stale_pages_json"]) == []
    errors = json.loads(row["ocr_page_errors_json"])
    assert "simulated page OCR failure" in errors["1"]

    database.add_stale_page(document_id, 1)
    run_page_ocr(
        database=database,
        settings=settings,
        document_id=document_id,
        page_number=1,
        engine=MockOcrEngine(),
    )
    row = database.get(document_id)
    assert row is not None
    assert json.loads(row["ocr_page_errors_json"]) == {}


def test_init_migrates_auto_rotate_column(settings) -> None:
    settings.ensure_dirs()
    connection = sqlite3.connect(settings.db_path)
    connection.execute(
        """
        CREATE TABLE documents (
            id TEXT PRIMARY KEY,
            original_filename TEXT NOT NULL,
            page_count INTEGER NOT NULL,
            size_bytes INTEGER NOT NULL,
            ocr_status TEXT NOT NULL DEFAULT 'not_started',
            ocr_error TEXT,
            ocr_message TEXT,
            ocr_pages_done INTEGER NOT NULL DEFAULT 0,
            ocr_started_at TEXT,
            ocr_finished_at TEXT,
            ocr_cancel_requested INTEGER NOT NULL DEFAULT 0,
            split_json TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
        """
    )
    connection.commit()
    connection.close()

    database = Database(settings)
    database.init()

    with database.connection() as connection:
        columns = {row["name"] for row in connection.execute("PRAGMA table_info(documents)")}
    assert "ocr_auto_rotate" in columns
    assert "page_rotations_json" in columns
    assert "ocr_stale_pages_json" in columns
    assert "ocr_page_errors_json" in columns
