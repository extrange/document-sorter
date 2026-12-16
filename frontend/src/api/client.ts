import type {
  DocumentDetail,
  DocumentSummary,
  HealthInfo,
  PageRotationMode,
  PageText,
  SplitImportResponse,
  SplitUpdatePayload,
} from "@/api/types";

const API_BASE = "/api";

export class ApiError extends Error {
  status: number;
  detail: unknown;

  constructor(status: number, detail: unknown, message?: string) {
    super(message || errorMessageFromDetail(detail) || `Request failed (${status})`);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

function errorMessageFromDetail(detail: unknown): string | null {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    const parts = detail
      .map((item) => {
        if (item && typeof item === "object" && "msg" in item) return String(item.msg);
        return typeof item === "string" ? item : null;
      })
      .filter((item): item is string => Boolean(item));
    return parts.length ? parts.join("; ") : null;
  }
  if (detail && typeof detail === "object") {
    if ("message" in detail && typeof detail.message === "string") return detail.message;
    if ("detail" in detail) return errorMessageFromDetail(detail.detail);
  }
  return null;
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) {
    if (error.message === "Failed to fetch") {
      return "Could not reach the backend. Is it running on port 8000?";
    }
    return error.message;
  }
  return "Something went wrong. Please try again.";
}

export function getImportErrors(error: unknown): string[] {
  if (error instanceof ApiError) {
    const detail = error.detail;
    if (detail && typeof detail === "object" && "errors" in detail) {
      const errors = (detail as { errors?: unknown }).errors;
      if (Array.isArray(errors) && errors.length) return errors.map(String);
    }
    return [error.message];
  }
  return [getErrorMessage(error)];
}

function parseJsonSafe(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

async function parseResponse(response: Response): Promise<unknown> {
  const text = await response.text();
  return parseJsonSafe(text);
}

async function request<T>(path: string, init?: RequestInit, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, { ...init, signal });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(0, "Could not reach the backend. Is it running on port 8000?");
  }
  const body = await parseResponse(response);
  if (!response.ok) {
    const detail =
      body && typeof body === "object" && "detail" in body
        ? (body as { detail: unknown }).detail
        : body;
    throw new ApiError(response.status, detail);
  }
  return body as T;
}

async function requestText(path: string, signal?: AbortSignal): Promise<string> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, { signal });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(0, "Could not reach the backend. Is it running on port 8000?");
  }
  const text = await response.text();
  if (!response.ok) {
    const body = parseJsonSafe(text);
    const detail =
      body && typeof body === "object" && "detail" in body
        ? (body as { detail: unknown }).detail
        : body;
    throw new ApiError(response.status, detail);
  }
  return text;
}

export const api = {
  health(signal?: AbortSignal): Promise<HealthInfo> {
    return request<HealthInfo>("/health", undefined, signal);
  },

  listDocuments(signal?: AbortSignal): Promise<DocumentSummary[]> {
    return request<DocumentSummary[]>("/documents", undefined, signal);
  },

  getDocument(id: string, signal?: AbortSignal): Promise<DocumentDetail> {
    return request<DocumentDetail>(`/documents/${encodeURIComponent(id)}`, undefined, signal);
  },

  getPageText(id: string, page: number, signal?: AbortSignal): Promise<PageText> {
    return request<PageText>(
      `/documents/${encodeURIComponent(id)}/pages/${page}/text`,
      undefined,
      signal,
    );
  },

  startOcr(id: string, force: boolean): Promise<DocumentDetail> {
    return request<DocumentDetail>(`/documents/${encodeURIComponent(id)}/ocr`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ force }),
    });
  },

  cancelOcr(id: string): Promise<DocumentDetail> {
    return request<DocumentDetail>(`/documents/${encodeURIComponent(id)}/ocr/cancel`, {
      method: "POST",
    });
  },

  retryPageOcr(id: string, page: number): Promise<DocumentDetail> {
    return request<DocumentDetail>(`/documents/${encodeURIComponent(id)}/pages/${page}/ocr`, {
      method: "POST",
    });
  },

  setPageRotation(id: string, page: number, rotation: number): Promise<DocumentDetail> {
    return request<DocumentDetail>(`/documents/${encodeURIComponent(id)}/pages/${page}/rotation`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rotation }),
    });
  },

  rotatePages(id: string, pages: number[], mode: PageRotationMode): Promise<DocumentDetail> {
    return request<DocumentDetail>(`/documents/${encodeURIComponent(id)}/pages/rotate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pages, mode }),
    });
  },

  updateSplit(id: string, payload: SplitUpdatePayload): Promise<DocumentDetail> {
    return request<DocumentDetail>(`/documents/${encodeURIComponent(id)}/split`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },

  importSplit(id: string, yaml: string): Promise<SplitImportResponse> {
    return request<SplitImportResponse>(`/documents/${encodeURIComponent(id)}/split/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ yaml }),
    });
  },

  getSplitYaml(id: string, signal?: AbortSignal): Promise<string> {
    return requestText(`/documents/${encodeURIComponent(id)}/split.yaml`, signal);
  },

  deleteDocument(id: string): Promise<{ message: string }> {
    return request<{ message: string }>(`/documents/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },
};

export function uploadDocument(
  file: File,
  onProgress: (percent: number) => void,
  signal?: AbortSignal,
): Promise<DocumentDetail> {
  return new Promise<DocumentDetail>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_BASE}/documents`);
    xhr.responseType = "text";
    xhr.timeout = 0;

    const abortListener = () => xhr.abort();
    signal?.addEventListener("abort", abortListener, { once: true });

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
      }
    };

    const cleanUp = () => signal?.removeEventListener("abort", abortListener);

    xhr.onload = () => {
      cleanUp();
      const body = parseJsonSafe(xhr.responseText);
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(100);
        resolve(body as DocumentDetail);
        return;
      }
      const detail =
        body && typeof body === "object" && "detail" in body
          ? (body as { detail: unknown }).detail
          : body;
      reject(new ApiError(xhr.status, detail));
    };

    xhr.onerror = () => {
      cleanUp();
      reject(new ApiError(0, "Upload failed. Check that the backend is running."));
    };

    xhr.onabort = () => {
      cleanUp();
      reject(new DOMException("Upload cancelled", "AbortError"));
    };

    xhr.ontimeout = () => {
      cleanUp();
      reject(new ApiError(0, "The upload timed out."));
    };

    const form = new FormData();
    form.append("file", file);
    xhr.send(form);
  });
}

function pageImageUrl(documentId: string, page: number, kind: string, version?: string): string {
  const base = `${API_BASE}/documents/${encodeURIComponent(documentId)}/pages/${page}/${kind}`;
  return version ? `${base}?v=${encodeURIComponent(version)}` : base;
}

export function thumbnailUrl(
  documentId: string,
  page: number,
  version?: string,
  width?: number,
): string {
  const base = `${API_BASE}/documents/${encodeURIComponent(documentId)}/pages/${page}/thumbnail`;
  const params = new URLSearchParams();
  if (version) params.set("v", version);
  if (width) params.set("w", String(width));
  const query = params.toString();
  return query ? `${base}?${query}` : base;
}

export function previewUrl(documentId: string, page: number, version?: string): string {
  return pageImageUrl(documentId, page, "preview", version);
}

export interface PreviewDetailRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** High-resolution crop of the visible page region, rendered server-side (up to 600 DPI). */
export function previewDetailUrl(
  documentId: string,
  page: number,
  version: string | undefined,
  rect: PreviewDetailRect,
  width: number,
): string {
  const base = `${API_BASE}/documents/${encodeURIComponent(documentId)}/pages/${page}/preview/detail`;
  const params = new URLSearchParams();
  if (version) params.set("v", version);
  params.set("x0", rect.x0.toFixed(4));
  params.set("y0", rect.y0.toFixed(4));
  params.set("x1", rect.x1.toFixed(4));
  params.set("y1", rect.y1.toFixed(4));
  params.set("w", String(width));
  return `${base}?${params.toString()}`;
}

export function ocrPdfUrl(documentId: string): string {
  return `${API_BASE}/documents/${encodeURIComponent(documentId)}/files/ocr.pdf`;
}

export function splitYamlUrl(documentId: string): string {
  return `${API_BASE}/documents/${encodeURIComponent(documentId)}/split.yaml`;
}

export function exportZipUrl(documentId: string): string {
  return `${API_BASE}/documents/${encodeURIComponent(documentId)}/export.zip`;
}

export function segmentPdfUrl(documentId: string, segmentId: string): string {
  return `${API_BASE}/documents/${encodeURIComponent(documentId)}/segments/${encodeURIComponent(segmentId)}.pdf`;
}
