from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="DOCSORTER_",
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    data_dir: Path = REPO_ROOT / "data"
    frontend_dist: Path = REPO_ROOT / "frontend" / "dist"

    max_upload_mb: int = 512
    ocr_engine: str = "ppocrv6"
    ocr_device: str = "cpu"
    ocr_dpi: int = 300
    ocr_textline_orientation: bool = True
    ocr_min_confidence: float = 0.2
    ocr_orientation_dpi: int = 150
    ocr_orientation_min_confidence: float = 0.9
    ocr_skip_existing_text: bool = True
    ocr_visible_text_min_chars: int = 20
    ocr_scan_image_coverage: float = 0.35
    thumb_width: int = 220
    preview_width: int = 1400
    gs_timeout_seconds: int = 1800

    @property
    def db_path(self) -> Path:
        return self.data_dir / "app.db"

    @property
    def documents_dir(self) -> Path:
        return self.data_dir / "documents"

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024

    def ensure_dirs(self) -> None:
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.documents_dir.mkdir(parents=True, exist_ok=True)


@lru_cache
def get_settings() -> Settings:
    return Settings()
