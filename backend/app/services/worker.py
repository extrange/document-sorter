from __future__ import annotations

import logging
import queue
import threading
from typing import Any

from ..config import Settings
from ..db import Database
from .ocr_engine import (
    OcrEngine,
    OrientationDetector,
    build_engine,
    build_orientation_detector,
)
from .ocr_pipeline import run_ocr_job

logger = logging.getLogger(__name__)


class OcrWorker:
    def __init__(self, database: Database, settings: Settings) -> None:
        self.database = database
        self.settings = settings
        self._queue: queue.Queue[str | None] = queue.Queue()
        self._thread = threading.Thread(target=self._loop, name="ocr-worker", daemon=True)
        self._engine: OcrEngine | None = None
        self._orientation_detector: OrientationDetector | None = None
        self._started = False

    def start(self) -> None:
        if self._started:
            return
        self._started = True
        pending = self.database.requeue_interrupted()
        self._thread.start()
        for document_id in pending:
            self._queue.put(document_id)

    def stop(self) -> None:
        self._queue.put(None)

    def enqueue(self, document_id: str) -> None:
        self._queue.put(document_id)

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
            document_id = self._queue.get()
            if document_id is None:
                break
            try:
                if not self.database.claim_ocr(document_id):
                    continue
                self.database.update(document_id, ocr_message="Loading OCR engine")
                run_ocr_job(
                    database=self.database,
                    settings=self.settings,
                    document_id=document_id,
                    engine=self._get_engine(),
                    orientation_detector=self._get_orientation_detector(),
                )
            except Exception as exc:  # pragma: no cover - defensive
                logger.exception("Unhandled OCR worker error for %s", document_id)
                self.database.update(
                    document_id,
                    ocr_status="failed",
                    ocr_error=str(exc),
                    ocr_message="OCR failed",
                )
        logger.info("OCR worker stopped")


def worker_from_state(state: Any) -> OcrWorker:
    return state.ocr_worker
