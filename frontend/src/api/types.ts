export type OcrStatus = "not_started" | "queued" | "running" | "done" | "failed" | "cancelled";

export interface HealthInfo {
  status: string;
  version: string;
  engine: string;
  device: string;
}

export type OcrPhase = "preparing" | "orientation" | "ocr" | "finalizing";

export interface OcrInfo {
  status: OcrStatus;
  pages_done: number;
  page_count: number;
  pages_to_ocr: number;
  pages_skipped: number;
  progress: number;
  phase: OcrPhase | null;
  phase_done: number;
  phase_total: number;
  phase_started_at: string | null;
  message: string | null;
  error: string | null;
  engine: string;
  device: string;
  started_at: string | null;
  finished_at: string | null;
  cancel_requested: boolean;
  can_download: boolean;
}

export interface DocumentSummary {
  id: string;
  filename: string;
  page_count: number;
  size_bytes: number;
  created_at: string;
  updated_at: string;
  document_count: number;
  ocr: OcrInfo;
}

export interface Segment {
  id: string;
  title: string;
  pages: number[];
}

export interface SplitState {
  documents: Segment[];
  excluded_pages: number[];
}

export interface DuplicatePage {
  page: number;
  document_ids: string[];
  titles: string[];
}

export interface ValidationInfo {
  can_export: boolean;
  total_pages: number;
  assigned_count: number;
  excluded_count: number;
  unassigned_pages: number[];
  duplicate_pages: DuplicatePage[];
  conflicting_pages: number[];
  empty_document_ids: string[];
  missing_ranges: string[];
  excluded_ranges: string[];
  issues: string[];
}

export interface PageOcrInfo {
  pending_pages: number[];
  errors: Record<string, string>;
}

export type PageRotationMode = "left" | "right" | "reset";

export interface PageTextLine {
  text: string;
  score: number;
  box: number[];
}

export interface PageText {
  page: number;
  engine: string;
  skipped: boolean;
  image_width: number;
  image_height: number;
  lines: PageTextLine[];
  average_score: number | null;
}

export interface DocumentDetail extends DocumentSummary {
  split: SplitState;
  validation: ValidationInfo;
  page_rotations: Record<string, number>;
  page_ocr: PageOcrInfo;
  source_available: boolean;
  ocr_pdf_available: boolean;
}

export interface SplitUpdatePayload {
  documents: Array<{ id?: string; title: string; pages: number[] }>;
  excluded_pages: number[];
}

export interface SplitImportResponse {
  document: DocumentDetail;
  warnings: string[];
}

export interface SplitDraft {
  documents: Segment[];
  excluded_pages: number[];
}
