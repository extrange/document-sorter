from __future__ import annotations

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
    progress: float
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


class MessageResponse(BaseModel):
    message: str
