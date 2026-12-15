from __future__ import annotations

import json
import sqlite3
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from .config import Settings
from .schemas import SplitState

SCHEMA = """
CREATE TABLE IF NOT EXISTS documents (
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
    ocr_auto_rotate INTEGER NOT NULL DEFAULT 0,
    ocr_phase TEXT,
    ocr_phase_started_at TEXT,
    ocr_phase_done INTEGER NOT NULL DEFAULT 0,
    ocr_phase_total INTEGER NOT NULL DEFAULT 0,
    ocr_skipped_pages_json TEXT NOT NULL DEFAULT '[]',
    page_rotations_json TEXT NOT NULL DEFAULT '{}',
    ocr_stale_pages_json TEXT NOT NULL DEFAULT '[]',
    ocr_page_errors_json TEXT NOT NULL DEFAULT '{}',
    split_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_documents_created ON documents(created_at DESC);
"""

_MUTABLE_COLUMNS = {
    "ocr_status",
    "ocr_error",
    "ocr_message",
    "ocr_pages_done",
    "ocr_started_at",
    "ocr_finished_at",
    "ocr_cancel_requested",
    "ocr_auto_rotate",
    "ocr_phase",
    "ocr_phase_started_at",
    "ocr_phase_done",
    "ocr_phase_total",
    "ocr_skipped_pages_json",
    "page_rotations_json",
    "ocr_stale_pages_json",
    "ocr_page_errors_json",
    "split_json",
    "updated_at",
}


def utc_now() -> str:
    return datetime.now(UTC).isoformat()


def parse_stale_pages(raw: str | None) -> list[int]:
    """Parse the stored list of pages whose OCR text should be refreshed."""
    try:
        payload = json.loads(raw or "[]")
    except (TypeError, json.JSONDecodeError):
        return []
    if not isinstance(payload, list):
        return []
    pages: set[int] = set()
    for value in payload:
        try:
            page = int(value)
        except (TypeError, ValueError):
            continue
        if page >= 1:
            pages.add(page)
    return sorted(pages)


def parse_page_errors(raw: str | None) -> dict[int, str]:
    try:
        payload = json.loads(raw or "{}")
    except (TypeError, json.JSONDecodeError):
        return {}
    if not isinstance(payload, dict):
        return {}
    errors: dict[int, str] = {}
    for key, value in payload.items():
        try:
            page = int(key)
        except (TypeError, ValueError):
            continue
        if page >= 1 and isinstance(value, str) and value.strip():
            errors[page] = value
    return errors


def parse_page_rotations(raw: str | None) -> dict[int, int]:
    """Parse the stored manual page rotations, keeping valid clockwise turns."""
    try:
        payload = json.loads(raw or "{}")
    except (TypeError, json.JSONDecodeError):
        return {}
    if not isinstance(payload, dict):
        return {}
    rotations: dict[int, int] = {}
    for key, value in payload.items():
        try:
            page = int(key)
            rotation = int(value) % 360
        except (TypeError, ValueError):
            continue
        if page >= 1 and rotation in {90, 180, 270}:
            rotations[page] = rotation
    return rotations


class Database:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.path = settings.db_path
        self._write_lock = threading.Lock()

    def connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.path, timeout=30)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys=ON")
        conn.execute("PRAGMA busy_timeout=30000")
        return conn

    @contextmanager
    def connection(self) -> Iterator[sqlite3.Connection]:
        conn = self.connect()
        try:
            yield conn
        finally:
            conn.close()

    def init(self) -> None:
        self.settings.ensure_dirs()
        with self.connection() as conn:
            conn.execute("PRAGMA journal_mode=WAL")
            conn.executescript(SCHEMA)
            columns = {row["name"] for row in conn.execute("PRAGMA table_info(documents)")}
            if "ocr_auto_rotate" not in columns:
                conn.execute(
                    "ALTER TABLE documents ADD COLUMN ocr_auto_rotate INTEGER NOT NULL DEFAULT 0"
                )
            if "ocr_phase" not in columns:
                conn.execute("ALTER TABLE documents ADD COLUMN ocr_phase TEXT")
            if "ocr_phase_started_at" not in columns:
                conn.execute("ALTER TABLE documents ADD COLUMN ocr_phase_started_at TEXT")
            if "ocr_phase_done" not in columns:
                conn.execute(
                    "ALTER TABLE documents ADD COLUMN ocr_phase_done INTEGER NOT NULL DEFAULT 0"
                )
            if "ocr_phase_total" not in columns:
                conn.execute(
                    "ALTER TABLE documents ADD COLUMN ocr_phase_total INTEGER NOT NULL DEFAULT 0"
                )
            if "ocr_skipped_pages_json" not in columns:
                conn.execute(
                    "ALTER TABLE documents ADD COLUMN ocr_skipped_pages_json "
                    "TEXT NOT NULL DEFAULT '[]'"
                )
            if "page_rotations_json" not in columns:
                conn.execute(
                    "ALTER TABLE documents ADD COLUMN page_rotations_json "
                    "TEXT NOT NULL DEFAULT '{}'"
                )
            if "ocr_stale_pages_json" not in columns:
                conn.execute(
                    "ALTER TABLE documents ADD COLUMN ocr_stale_pages_json "
                    "TEXT NOT NULL DEFAULT '[]'"
                )
            if "ocr_page_errors_json" not in columns:
                conn.execute(
                    "ALTER TABLE documents ADD COLUMN ocr_page_errors_json "
                    "TEXT NOT NULL DEFAULT '{}'"
                )
            conn.commit()

    def create(
        self,
        *,
        document_id: str,
        original_filename: str,
        page_count: int,
        size_bytes: int,
        split: SplitState,
    ) -> sqlite3.Row:
        now = utc_now()
        with self._write_lock, self.connection() as conn:
            conn.execute(
                """
                INSERT INTO documents (
                    id, original_filename, page_count, size_bytes,
                    ocr_status, ocr_pages_done, ocr_cancel_requested,
                    split_json, created_at, updated_at
                ) VALUES (?, ?, ?, ?, 'not_started', 0, 0, ?, ?, ?)
                """,
                (
                    document_id,
                    original_filename,
                    page_count,
                    size_bytes,
                    split.model_dump_json(),
                    now,
                    now,
                ),
            )
            conn.commit()
        row = self.get(document_id)
        assert row is not None
        return row

    def get(self, document_id: str) -> sqlite3.Row | None:
        with self.connection() as conn:
            return conn.execute("SELECT * FROM documents WHERE id = ?", (document_id,)).fetchone()

    def list(self, limit: int = 200) -> list[sqlite3.Row]:
        with self.connection() as conn:
            return list(
                conn.execute(
                    "SELECT * FROM documents ORDER BY created_at DESC LIMIT ?", (limit,)
                ).fetchall()
            )

    def update(self, document_id: str, **fields: Any) -> None:
        unknown = set(fields) - _MUTABLE_COLUMNS
        if unknown:
            raise ValueError(f"Unknown document columns: {sorted(unknown)}")
        if not fields:
            return
        fields.setdefault("updated_at", utc_now())
        assignments = ", ".join(f"{column} = ?" for column in fields)
        values = [fields[column] for column in fields]
        with self._write_lock, self.connection() as conn:
            conn.execute(
                f"UPDATE documents SET {assignments} WHERE id = ?",
                [*values, document_id],
            )
            conn.commit()

    def set_split(self, document_id: str, split: SplitState) -> None:
        self.update(document_id, split_json=split.model_dump_json())

    def get_split(self, row: sqlite3.Row) -> SplitState:
        return SplitState.model_validate(json.loads(row["split_json"]))

    def delete(self, document_id: str) -> bool:
        with self._write_lock, self.connection() as conn:
            cursor = conn.execute("DELETE FROM documents WHERE id = ?", (document_id,))
            conn.commit()
            return cursor.rowcount > 0

    def claim_ocr(self, document_id: str) -> bool:
        now = utc_now()
        with self._write_lock, self.connection() as conn:
            cursor = conn.execute(
                """
                UPDATE documents
                SET ocr_status = 'running',
                    ocr_error = NULL,
                    ocr_message = 'Preparing document',
                    ocr_started_at = ?,
                    ocr_finished_at = NULL,
                    ocr_cancel_requested = 0,
                    ocr_phase = 'preparing',
                    ocr_phase_started_at = ?,
                    ocr_phase_done = 0,
                    ocr_phase_total = 0,
                    ocr_skipped_pages_json = '[]',
                    updated_at = ?
                WHERE id = ? AND ocr_status = 'queued'
                """,
                (now, now, now, document_id),
            )
            conn.commit()
            return cursor.rowcount > 0

    def requeue_interrupted(self) -> list[str]:
        now = utc_now()
        with self._write_lock, self.connection() as conn:
            conn.execute(
                """
                UPDATE documents
                SET ocr_status = 'queued',
                    ocr_message = 'Interrupted, waiting to resume',
                    ocr_cancel_requested = 0,
                    updated_at = ?
                WHERE ocr_status = 'running'
                """,
                (now,),
            )
            rows = conn.execute(
                "SELECT id FROM documents WHERE ocr_status = 'queued' ORDER BY created_at"
            ).fetchall()
            conn.commit()
        return [row["id"] for row in rows]

    def cancel_requested(self, document_id: str) -> bool:
        with self.connection() as conn:
            row = conn.execute(
                "SELECT ocr_cancel_requested FROM documents WHERE id = ?", (document_id,)
            ).fetchone()
        return bool(row and row["ocr_cancel_requested"])

    def stale_page_tasks(self) -> list[tuple[str, int]]:
        with self.connection() as conn:
            rows = conn.execute(
                "SELECT id, ocr_stale_pages_json FROM documents "
                "WHERE ocr_status = 'done' AND ocr_stale_pages_json != '[]'"
            ).fetchall()
        return [
            (row["id"], page)
            for row in rows
            for page in parse_stale_pages(row["ocr_stale_pages_json"])
        ]

    def _update_page_state(
        self,
        document_id: str,
        *,
        add: tuple[int, ...] = (),
        remove: tuple[int, ...] = (),
        error_page: int | None = None,
        error_message: str | None = None,
    ) -> None:
        with self._write_lock, self.connection() as conn:
            row = conn.execute(
                "SELECT ocr_stale_pages_json, ocr_page_errors_json FROM documents WHERE id = ?",
                (document_id,),
            ).fetchone()
            if row is None:
                return
            stale = set(parse_stale_pages(row["ocr_stale_pages_json"]))
            stale.update(add)
            stale.difference_update(remove)
            errors = parse_page_errors(row["ocr_page_errors_json"])
            if error_page is not None:
                if error_message:
                    errors[error_page] = error_message
                else:
                    errors.pop(error_page, None)
            conn.execute(
                "UPDATE documents SET ocr_stale_pages_json = ?, ocr_page_errors_json = ?, "
                "updated_at = ? WHERE id = ?",
                (
                    json.dumps(sorted(stale)),
                    json.dumps({str(page): message for page, message in errors.items()}),
                    utc_now(),
                    document_id,
                ),
            )
            conn.commit()

    def add_stale_page(self, document_id: str, page: int) -> None:
        self._update_page_state(
            document_id,
            add=(page,),
            error_page=page,
            error_message=None,
        )

    def remove_stale_page(self, document_id: str, page: int) -> None:
        self._update_page_state(
            document_id,
            remove=(page,),
            error_page=page,
            error_message=None,
        )

    def fail_page_ocr(self, document_id: str, page: int, message: str) -> None:
        self._update_page_state(
            document_id,
            remove=(page,),
            error_page=page,
            error_message=message,
        )

    def clear_page_error(self, document_id: str, page: int) -> None:
        self._update_page_state(document_id, error_page=page, error_message=None)

    def clear_ocr_artifacts(self, document_id: str) -> None:
        root = self.settings.documents_dir / document_id
        for path in [
            root / "ocr.pdf",
            root / "stripped.pdf",
            root / "oriented.pdf",
            root / "render.pdf",
            root / "orientation.json",
            root / "text_pages.json",
        ]:
            path.unlink(missing_ok=True)
        pages_dir = root / "ocr_pages"
        if pages_dir.exists():
            for path in pages_dir.glob("*.json"):
                path.unlink(missing_ok=True)
        for thumb_dir in sorted(root.glob("thumbnails*")):
            if thumb_dir.is_dir():
                for path in thumb_dir.glob("*"):
                    path.unlink(missing_ok=True)
        preview_dir = root / "previews"
        if preview_dir.exists():
            for path in preview_dir.glob("*"):
                path.unlink(missing_ok=True)
        self.update(
            document_id,
            ocr_status="not_started",
            ocr_pages_done=0,
            ocr_error=None,
            ocr_message=None,
            ocr_started_at=None,
            ocr_finished_at=None,
            ocr_cancel_requested=0,
            ocr_phase=None,
            ocr_phase_started_at=None,
            ocr_phase_done=0,
            ocr_phase_total=0,
            ocr_skipped_pages_json="[]",
            ocr_stale_pages_json="[]",
            ocr_page_errors_json="{}",
        )

    def document_dir(self, document_id: str) -> Path:
        return self.settings.documents_dir / document_id
