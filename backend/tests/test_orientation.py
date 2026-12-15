from __future__ import annotations

import json
import shutil
import sqlite3

import pymupdf as fitz
from app.db import Database
from app.services.ocr_engine import MockOcrEngine, MockOrientationDetector
from app.services.ocr_pipeline import page_cache_path, run_ocr_job, run_page_ocr, run_page_ocrs
from app.services.pdf import extract_text_by_page
from app.services.serializers import ocr_info
from app.splitting import default_split


class FakeOrientationDetector:
    def __init__(self, angles: dict[int, int], score: float = 0.99) -> None:
        self.angles = angles
        self.score = score

    def detect(self, image_rgb, page_number: int) -> tuple[int, float]:
        return self.angles.get(page_number, 0), self.score


class PhaseRecordingDetector(FakeOrientationDetector):
    def __init__(self, database: Database, document_id: str) -> None:
        super().__init__({})
        self.database = database
        self.document_id = document_id
        self.snapshot = None

    def detect(self, image_rgb, page_number: int) -> tuple[int, float]:
        if self.snapshot is None:
            self.snapshot = self.database.get(self.document_id)
        return super().detect(image_rgb, page_number)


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


class ProgressRecordingEngine(RecordingEngine):
    def __init__(self, database: Database, document_id: str) -> None:
        super().__init__()
        self.database = database
        self.document_id = document_id
        self.progress: list[tuple[int, int]] = []

    def process(self, image_rgb, page_number: int):
        row = self.database.get(self.document_id)
        assert row is not None
        self.progress.append((int(row["ocr_pages_done"]), int(row["ocr_phase_done"])))
        return super().process(image_rgb, page_number)


class FailingEngine:
    name = "failing mock"
    slug = "failing-mock"

    def process(self, image_rgb, page_number: int):
        raise RuntimeError("simulated page OCR failure")


def _prepare_document(settings, scanned_pdf, document_id: str) -> Database:
    database = Database(settings)
    database.init()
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
    return database


def test_auto_orientation_builds_upright_pdf(settings, scanned_pdf) -> None:
    document_id = "orientation-test"
    database = _prepare_document(settings, scanned_pdf, document_id)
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


def test_low_confidence_orientation_is_left_untouched(settings, scanned_pdf) -> None:
    document_id = "orientation-low-confidence"
    database = _prepare_document(settings, scanned_pdf, document_id)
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


def test_full_ocr_applies_manual_rotation_before_recognition(settings, scanned_pdf) -> None:
    document_id = "manual-rotation-full"
    database = _prepare_document(settings, scanned_pdf, document_id)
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


def test_page_ocr_replaces_only_the_requested_page(settings, scanned_pdf) -> None:
    document_id = "page-ocr"
    database = _prepare_document(settings, scanned_pdf, document_id)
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
    calls: list[str] = []

    def engine_factory() -> RecordingEngine:
        calls.append("engine")
        return engine

    run_page_ocr(
        database=database,
        settings=settings,
        document_id=document_id,
        page_number=2,
        engine_factory=engine_factory,
    )

    row = database.get(document_id)
    assert row is not None
    assert calls == ["engine"]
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


def test_batch_page_ocr_replaces_all_pages_in_one_pass(settings, scanned_pdf) -> None:
    document_id = "page-ocr-batch"
    database = _prepare_document(settings, scanned_pdf, document_id)
    folder = settings.documents_dir / document_id
    run_ocr_job(
        database=database,
        settings=settings,
        document_id=document_id,
        engine=MockOcrEngine(),
        orientation_detector=FakeOrientationDetector({}),
    )

    database.update(document_id, page_rotations_json='{"1": 90, "3": 270}')
    database.add_stale_page(document_id, 1)
    database.add_stale_page(document_id, 3)
    engine = RecordingEngine()

    run_page_ocrs(
        database=database,
        settings=settings,
        document_id=document_id,
        page_numbers=[1, 3],
        engine_factory=lambda: engine,
    )

    row = database.get(document_id)
    assert row is not None
    assert engine.pages == [1, 3]
    assert json.loads(row["ocr_stale_pages_json"]) == []
    assert json.loads(row["ocr_page_errors_json"]) == {}
    assert json.loads(page_cache_path(settings, document_id, 1).read_text())["rotation"] == 90
    assert json.loads(page_cache_path(settings, document_id, 3).read_text())["rotation"] == 270

    ocr_pdf = fitz.open(folder / "ocr.pdf")
    try:
        assert [page.rotation for page in ocr_pdf] == [90, 0, 270]
        assert "Mock OCR text for page 1" in ocr_pdf[0].get_text()
        assert "Mock OCR text for page 2" in ocr_pdf[1].get_text()
        assert "Mock OCR text for page 3" in ocr_pdf[2].get_text()
    finally:
        ocr_pdf.close()


def test_page_ocr_failure_is_reported_and_retryable(settings, scanned_pdf) -> None:
    document_id = "page-ocr-failure"
    database = _prepare_document(settings, scanned_pdf, document_id)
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


def test_pages_with_existing_text_skip_orientation_and_ocr(
    settings,
    sample_pdf,
) -> None:
    document_id = "skip-existing-text"
    database = _prepare_document(settings, sample_pdf, document_id)
    folder = settings.documents_dir / document_id
    engine = RecordingEngine()

    run_ocr_job(
        database=database,
        settings=settings,
        document_id=document_id,
        engine=engine,
        orientation_detector=FakeOrientationDetector({1: 90, 2: 180, 3: 270}),
    )

    row = database.get(document_id)
    assert row is not None
    assert row["ocr_status"] == "done"
    assert engine.pages == []
    assert row["ocr_pages_done"] == 0
    assert json.loads(row["ocr_skipped_pages_json"]) == [1, 2, 3]
    assert row["ocr_phase"] is None
    assert not (folder / "oriented.pdf").exists()
    assert "already had text" in row["ocr_message"]

    orientation = json.loads((folder / "orientation.json").read_text())
    assert orientation["rotated"] == 0
    assert [page["skipped"] for page in orientation["pages"]] == [True, True, True]

    for page_number in range(1, 4):
        cache = json.loads(page_cache_path(settings, document_id, page_number).read_text())
        assert cache["skipped"] is True
        assert cache["lines"] == []

    ocr_pdf = folder / "ocr.pdf"
    text = extract_text_by_page(ocr_pdf)
    assert "Invoice page 1" in text[0]
    assert "Invoice page 3" in text[2]
    assert not any("Mock OCR text" in page_text for page_text in text)

    info = ocr_info(row, settings)
    assert info.pages_to_ocr == 0
    assert info.pages_skipped == 3
    assert info.progress == 1.0


def test_models_are_not_loaded_when_every_page_has_text(settings, sample_pdf) -> None:
    document_id = "skip-models"
    database = _prepare_document(settings, sample_pdf, document_id)
    calls: list[str] = []

    def engine_factory() -> MockOcrEngine:
        calls.append("engine")
        return MockOcrEngine()

    def orientation_factory() -> MockOrientationDetector:
        calls.append("orientation")
        return MockOrientationDetector()

    run_ocr_job(
        database=database,
        settings=settings,
        document_id=document_id,
        engine_factory=engine_factory,
        orientation_factory=orientation_factory,
    )

    assert calls == []
    row = database.get(document_id)
    assert row is not None
    assert row["ocr_status"] == "done"


def test_models_are_loaded_for_scanned_pages(settings, scanned_pdf) -> None:
    document_id = "load-models"
    database = _prepare_document(settings, scanned_pdf, document_id)
    calls: list[str] = []

    def engine_factory() -> MockOcrEngine:
        calls.append("engine")
        return MockOcrEngine()

    def orientation_factory() -> MockOrientationDetector:
        calls.append("orientation")
        return MockOrientationDetector()

    run_ocr_job(
        database=database,
        settings=settings,
        document_id=document_id,
        engine_factory=engine_factory,
        orientation_factory=orientation_factory,
    )

    assert calls == ["orientation", "engine"]
    row = database.get(document_id)
    assert row is not None
    assert row["ocr_status"] == "done"


def test_mixed_pdf_only_ocrs_the_scanned_pages(
    settings,
    sample_pdf,
    scanned_pdf,
) -> None:
    mixed = settings.data_dir / "mixed.pdf"
    mixed.parent.mkdir(parents=True, exist_ok=True)
    output = fitz.open()
    try:
        for source, page_number in ((sample_pdf, 0), (scanned_pdf, 0), (sample_pdf, 2)):
            source_document = fitz.open(source)
            try:
                output.insert_pdf(
                    source_document,
                    from_page=page_number,
                    to_page=page_number,
                )
            finally:
                source_document.close()
        output.save(mixed)
    finally:
        output.close()

    document_id = "mixed-text-and-scan"
    database = _prepare_document(settings, mixed, document_id)
    folder = settings.documents_dir / document_id
    engine = RecordingEngine()

    run_ocr_job(
        database=database,
        settings=settings,
        document_id=document_id,
        engine=engine,
        orientation_detector=FakeOrientationDetector({}),
    )

    row = database.get(document_id)
    assert row is not None
    assert row["ocr_status"] == "done"
    assert engine.pages == [2]
    assert row["ocr_pages_done"] == 1
    assert json.loads(row["ocr_skipped_pages_json"]) == [1, 3]

    text = extract_text_by_page(folder / "ocr.pdf")
    assert "Invoice page 1" in text[0]
    assert "Mock OCR text for page 2" in text[1]
    assert "Invoice page 3" in text[2]
    assert "Mock OCR text" not in text[0]

    info = ocr_info(row, settings)
    assert info.pages_to_ocr == 1
    assert info.pages_skipped == 2


def test_rotating_an_existing_text_page_does_not_run_ocr(
    settings,
    sample_pdf,
) -> None:
    document_id = "rotate-existing-text"
    database = _prepare_document(settings, sample_pdf, document_id)
    folder = settings.documents_dir / document_id
    run_ocr_job(
        database=database,
        settings=settings,
        document_id=document_id,
        engine=MockOcrEngine(),
        orientation_detector=FakeOrientationDetector({}),
    )

    database.update(document_id, page_rotations_json='{"1": 90}')
    database.add_stale_page(document_id, 1)
    calls: list[str] = []

    def engine_factory() -> RecordingEngine:
        calls.append("engine")
        return RecordingEngine()

    run_page_ocr(
        database=database,
        settings=settings,
        document_id=document_id,
        page_number=1,
        engine_factory=engine_factory,
    )

    assert calls == []
    cache = json.loads(page_cache_path(settings, document_id, 1).read_text())
    assert cache["skipped"] is True
    assert cache["rotation"] == 90
    ocr_pdf = fitz.open(folder / "ocr.pdf")
    try:
        assert ocr_pdf[0].rotation == 90
        assert "Invoice page 1" in ocr_pdf[0].get_text()
    finally:
        ocr_pdf.close()


def test_orientation_phase_progress_is_recorded(settings, scanned_pdf) -> None:
    document_id = "orientation-phase"
    database = _prepare_document(settings, scanned_pdf, document_id)
    detector = PhaseRecordingDetector(database, document_id)

    run_ocr_job(
        database=database,
        settings=settings,
        document_id=document_id,
        engine=MockOcrEngine(),
        orientation_detector=detector,
    )

    snapshot = detector.snapshot
    assert snapshot is not None
    assert snapshot["ocr_phase"] == "orientation"
    assert snapshot["ocr_phase_total"] == 3
    assert snapshot["ocr_phase_done"] == 0
    assert snapshot["ocr_phase_started_at"] is not None
    assert ocr_info(snapshot, settings).progress == 0.0

    row = database.get(document_id)
    assert row is not None
    assert row["ocr_phase"] is None
    assert row["ocr_phase_total"] == 3
    assert row["ocr_phase_done"] == 3


def test_ocr_phase_updates_completed_page_counts(settings, scanned_pdf) -> None:
    document_id = "ocr-progress"
    database = _prepare_document(settings, scanned_pdf, document_id)
    engine = ProgressRecordingEngine(database, document_id)

    run_ocr_job(
        database=database,
        settings=settings,
        document_id=document_id,
        engine=engine,
        orientation_detector=FakeOrientationDetector({}),
    )

    assert engine.pages == [1, 2, 3]
    assert engine.progress == [(0, 0), (1, 1), (2, 2)]
    row = database.get(document_id)
    assert row is not None
    assert row["ocr_pages_done"] == 3
    assert row["ocr_phase_done"] == 3
    assert row["ocr_phase_total"] == 3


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
    assert "ocr_phase" in columns
    assert "ocr_phase_started_at" in columns
    assert "ocr_phase_done" in columns
    assert "ocr_phase_total" in columns
    assert "ocr_skipped_pages_json" in columns
    assert "page_rotations_json" in columns
    assert "ocr_stale_pages_json" in columns
    assert "ocr_page_errors_json" in columns
