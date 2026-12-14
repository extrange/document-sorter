from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class Segment(BaseModel):
    id: str
    title: str
    pages: list[int] = Field(default_factory=list)


class SplitState(BaseModel):
    documents: list[Segment] = Field(default_factory=list)
    excluded_pages: list[int] = Field(default_factory=list)


class SegmentInput(BaseModel):
    id: str | None = None
    title: str = ""
    pages: list[int] = Field(default_factory=list)


class SplitUpdate(BaseModel):
    documents: list[SegmentInput] = Field(default_factory=list)
    excluded_pages: list[int] = Field(default_factory=list)


class DuplicatePage(BaseModel):
    page: int
    document_ids: list[str]
    titles: list[str]


class ValidationInfo(BaseModel):
    can_export: bool
    total_pages: int
    assigned_count: int
    excluded_count: int
    unassigned_pages: list[int]
    duplicate_pages: list[DuplicatePage]
    conflicting_pages: list[int]
    empty_document_ids: list[str]
    missing_ranges: list[str]
    excluded_ranges: list[str]
    issues: list[str]


class OcrInfo(BaseModel):
    status: str
    pages_done: int
    page_count: int
    pages_to_ocr: int = 0
    pages_skipped: int = 0
    progress: float
    phase: str | None = None
    phase_done: int = 0
    phase_total: int = 0
    phase_started_at: str | None = None
    message: str | None = None
    error: str | None = None
    engine: str
    device: str
    started_at: str | None = None
    finished_at: str | None = None
    cancel_requested: bool = False
    can_download: bool = False


class DocumentSummary(BaseModel):
    id: str
    filename: str
    page_count: int
    size_bytes: int
    created_at: str
    updated_at: str
    document_count: int
    ocr: OcrInfo


class PageOcrInfo(BaseModel):
    pending_pages: list[int] = Field(default_factory=list)
    errors: dict[str, str] = Field(default_factory=dict)


class PageTextLine(BaseModel):
    text: str
    score: float = 0.0
    box: list[float] = Field(default_factory=list)


class PageText(BaseModel):
    page: int
    engine: str = ""
    skipped: bool = False
    image_width: int = 0
    image_height: int = 0
    lines: list[PageTextLine] = Field(default_factory=list)
    average_score: float | None = None


class DocumentDetail(DocumentSummary):
    split: SplitState
    validation: ValidationInfo
    page_rotations: dict[str, int] = Field(default_factory=dict)
    page_ocr: PageOcrInfo = Field(default_factory=PageOcrInfo)
    source_available: bool = True
    ocr_pdf_available: bool = False


class SplitImportRequest(BaseModel):
    yaml: str


class SplitImportResponse(BaseModel):
    document: DocumentDetail
    warnings: list[str] = Field(default_factory=list)


class OcrStartRequest(BaseModel):
    force: bool = False


class PageRotationUpdate(BaseModel):
    rotation: int = 0


class PageRotationBatch(BaseModel):
    pages: list[int] = Field(min_length=1)
    mode: Literal["left", "right", "reset"]


class MessageResponse(BaseModel):
    message: str
