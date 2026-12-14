import type { OcrStatus } from "@/api/types";

export function statusLabel(status: OcrStatus): string {
  switch (status) {
    case "not_started":
      return "OCR not started";
    case "queued":
      return "Queued";
    case "running":
      return "OCR running";
    case "done":
      return "OCR ready";
    case "failed":
      return "OCR failed";
    case "cancelled":
      return "OCR cancelled";
    default:
      return status;
  }
}

export function isOcrActive(status: OcrStatus): boolean {
  return status === "queued" || status === "running";
}
