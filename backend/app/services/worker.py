from __future__ import annotations

import logging
import queue
import threading
from dataclasses import dataclass
from typing import Any

from ..config import Settings
from ..db import Database
from .ocr_engine import (
    OcrEngine,
    OrientationDetector,
    build_engine,
    build_orientation_detector,
)
from .ocr_pipeline import run_ocr_job, run_page_ocr

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class OcrTask:
    document_id: str
    page_number: int | None = None


class OcrWorker:
    def __init__(self, database: Database, settings: Settings) -> None:
        self.database = database
        self.settings = settings
        self._queue: queue.Queue[OcrTask | None] = queue.Queue()
        self._thread = threading.Thread(target=self._loop, name="ocr-worker", daemon=True)
        self._engine: OcrEngine | None = None
        self._orientation_detector: OrientationDetector | None = None
        self._started = False

    def start(self) -> None:
        if self._started:
            return
        self._started = True
        pending = self.database.requeue_interrupted()
        stale_pages = self.database.stale_page_tasks()
        self._thread.start()
        for document_id in pending:
            self._queue.put(OcrTask(document_id))
        for document_id, page_number in stale_pages:
            self._queue.put(OcrTask(document_id, page_number))

    def stop(self) -> None:
        self._queue.put(None)

    def enqueue(self, document_id: str) -> None:
        self._queue.put(OcrTask(document_id))

    def enqueue_page(self, document_id: str, page_number: int) -> None:
        self._queue.put(OcrTask(document_id, page_number))

    def _get_engine(self) -> OcrEngine:
        if self._engine is None:
            self._engine = build_engine(self.settings)
        return self._engine

    def _get_orientation_detector(self) -> OrientationDetector:
        if self._orientation_detector is None:
            self._orientation_detector = build_orientation_detector(self.settings)
        return self._orientation_detector

    def _loop(self) -> None:
        logger.info("OCR worker started")
        while True:
            task = self._queue.get()
            if task is None:
                break
            if task.page_number is not None:
                self._repair_page(task.document_id, task.page_number)
            else:
                self._run_document(task.document_id)
        logger.info("OCR worker stopped")

    def _run_document(self, document_id: str) -> None:
        try:
            if not self.database.claim_ocr(document_id):
                return
            self.database.update(document_id, ocr_message="Preparing document")
            run_ocr_job(
                database=self.database,
                settings=self.settings,
                document_id=document_id,
                engine_factory=self._get_engine,
                orientation_factory=self._get_orientation_detector,
            )
        except Exception as exc:  # pragma: no cover - defensive
            logger.exception("Unhandled OCR worker error for %s", document_id)
            self.database.update(
                document_id,
                ocr_status="failed",
                ocr_error=str(exc),
                ocr_message="OCR failed",
            )

    def _repair_page(self, document_id: str, page_number: int) -> None:
        try:
            run_page_ocr(
                database=self.database,
                settings=self.settings,
                document_id=document_id,
                page_number=page_number,
                engine_factory=self._get_engine,
            )
        except Exception as exc:  # pragma: no cover - defensive
            logger.exception(
                "Unhandled page OCR worker error for %s page %s",
                document_id,
                page_number,
            )
            self.database.fail_page_ocr(document_id, page_number, str(exc))


def worker_from_state(state: Any) -> OcrWorker:
    return state.ocr_worker
