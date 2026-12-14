import { useRef, useState, type DragEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { FileText, LoaderCircle, Upload, UploadCloud, X } from "lucide-react";
import { toast } from "sonner";
import { api, getErrorMessage, uploadDocument } from "@/api/client";
import { queryKeys } from "@/api/hooks";
import { AutoRotateToggle } from "@/components/library/AutoRotateToggle";
import { Button } from "@/components/ui/Button";
import { cn, formatBytes } from "@/lib/utils";

const MAX_UPLOAD_BYTES = 512 * 1024 * 1024;
const AUTO_ROTATE_KEY = "document-sorter.auto-reorient";

function isPdf(file: File): boolean {
  return file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
}

function savedAutoRotate(): boolean {
  try {
    return window.localStorage.getItem(AUTO_ROTATE_KEY) === "1";
  } catch {
    return false;
  }
}

export function UploadDropzone() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const dragDepth = useRef(0);

  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [autoRotate, setAutoRotate] = useState(savedAutoRotate);

  const updateAutoRotate = (checked: boolean) => {
    setAutoRotate(checked);
    try {
      window.localStorage.setItem(AUTO_ROTATE_KEY, checked ? "1" : "0");
    } catch {
      // Private browsing or a blocked storage backend: keep the in-memory value.
    }
  };

  const beginUpload = async (candidate: File | undefined) => {
    if (!candidate || uploading) return;
    if (!isPdf(candidate)) {
      toast.error("Please choose a PDF file.");
      return;
    }
    if (candidate.size > MAX_UPLOAD_BYTES) {
      toast.error("This PDF is larger than the 512 MB limit.");
      return;
    }
    if (candidate.size === 0) {
      toast.error("This file appears to be empty.");
      return;
    }

    setFile(candidate);
    setUploading(true);
    setProgress(0);
    setError(null);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const document = await uploadDocument(candidate, setProgress, controller.signal);
      queryClient.setQueryData(queryKeys.detail(document.id), document);
      void queryClient.invalidateQueries({ queryKey: queryKeys.list });

      let ocrStarted = true;
      try {
        const started = await api.startOcr(document.id, false, autoRotate);
        queryClient.setQueryData(queryKeys.detail(document.id), started);
      } catch (startError) {
        ocrStarted = false;
        toast.warning("PDF uploaded, but OCR did not start", {
          description: getErrorMessage(startError),
        });
      }

      toast.success("PDF uploaded", {
        description: `${document.filename} · ${document.page_count.toLocaleString()} pages. ${
          ocrStarted ? "OCR is starting now." : "The OCR page will retry automatically."
        }`,
      });
      navigate(`/documents/${document.id}/ocr`, { state: { autoRotate } });
    } catch (uploadError) {
      if (uploadError instanceof DOMException && uploadError.name === "AbortError") {
        toast.message("Upload cancelled");
      } else {
        const message =
          uploadError instanceof Error ? uploadError.message : "The upload could not be completed.";
        setError(message);
        toast.error("Upload failed", { description: message });
      }
      setProgress(0);
      setFile(null);
    } finally {
      setUploading(false);
      abortRef.current = null;
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    if (uploading) return;
    const files = event.dataTransfer.files;
    if (files.length > 1) {
      toast.error("Upload one PDF at a time.");
    }
    void beginUpload(files[0]);
  };

  const cancelUpload = () => {
    abortRef.current?.abort();
  };

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="sr-only"
        onChange={(event) => {
          void beginUpload(event.target.files?.[0]);
          event.target.value = "";
        }}
        tabIndex={-1}
      />

      {!file ? (
        <div
          role="button"
          tabIndex={0}
          aria-label="Choose a scanned PDF to upload"
          onClick={() => inputRef.current?.click()}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              inputRef.current?.click();
            }
          }}
          onDragEnter={(event) => {
            event.preventDefault();
            dragDepth.current += 1;
            setDragging(true);
          }}
          onDragOver={(event) => event.preventDefault()}
          onDragLeave={(event) => {
            event.preventDefault();
            dragDepth.current = Math.max(0, dragDepth.current - 1);
            if (dragDepth.current === 0) setDragging(false);
          }}
          onDrop={handleDrop}
          className={cn(
            "group relative flex min-h-[248px] cursor-pointer flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed px-6 py-9 text-center transition-[background,border-color,box-shadow] duration-150",
            dragging
              ? "border-accent bg-[#eef7f3] shadow-[inset_0_0_0_2px_rgb(15_118_110/0.10)]"
              : "border-[#c8bfad] bg-[#fbf9f2] hover:border-[#9e9583] hover:bg-[#fdfbf6]",
          )}
        >
          <div
            className={cn(
              "pointer-events-none absolute inset-0 opacity-60 transition-opacity",
              dragging ? "opacity-100" : "group-hover:opacity-80",
            )}
            style={{
              backgroundImage:
                "radial-gradient(circle at 50% 0%, rgba(15,118,110,0.08), transparent 55%)",
            }}
          />
          <div
            className={cn(
              "relative grid size-14 place-items-center rounded-2xl border shadow-card transition-transform duration-150",
              dragging
                ? "scale-105 border-[#9fd2c8] bg-accent-soft text-accent"
                : "border-line bg-surface text-accent group-hover:-translate-y-0.5",
            )}
          >
            <UploadCloud className="size-6" strokeWidth={1.7} />
          </div>
          <h2 className="relative mt-4 font-display text-[22px] font-semibold text-ink">
            {dragging ? "Drop the PDF here" : "Add a scanned PDF"}
          </h2>
          <p className="relative mt-1 max-w-sm text-[13px] leading-5 text-ink-soft">
            Drag and drop a file, or choose one from your computer. Upload and OCR start
            immediately.
          </p>
          <span className="relative mt-4 inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-xs font-medium text-ink shadow-card group-hover:border-[#c9c0ae]">
            <Upload className="size-3.5" />
            Choose PDF
          </span>
          <p className="relative mt-3 text-[10px] font-medium uppercase tracking-[0.16em] text-ink-faint">
            PDF only · up to 512 MB
          </p>
        </div>
      ) : (
        <div className="relative overflow-hidden rounded-xl border border-line bg-[#fbf9f2] shadow-card">
          <div className="flex flex-wrap items-center gap-4 px-5 py-5">
            <div className="relative grid size-12 shrink-0 place-items-center rounded-xl border border-[#e2b7b0] bg-[#fdf0ee] text-[#b43a2e]">
              <FileText className="size-6" strokeWidth={1.7} />
              <span className="absolute -bottom-1.5 rounded bg-[#b43a2e] px-1 text-[8px] font-bold text-white">
                PDF
              </span>
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-semibold text-ink" title={file.name}>
                {file.name}
              </p>
              <p className="mt-0.5 text-[11px] text-ink-soft">
                {formatBytes(file.size)} · uploading {progress}%
              </p>
              <div className="mt-2.5 flex items-center gap-2">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#e7e0d1]">
                  <div
                    className="h-full rounded-full bg-accent transition-[width] duration-200"
                    style={{ width: `${Math.max(2, progress)}%` }}
                  />
                </div>
                <span className="w-9 text-right text-[10px] font-medium tabular-nums text-ink-soft">
                  {progress}%
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="ghost" onClick={cancelUpload}>
                <X className="size-3.5" />
                Cancel
              </Button>
              <Button variant="primary" disabled>
                <LoaderCircle className="size-4 animate-spin" />
                Uploading
              </Button>
            </div>
          </div>
          <div className="border-t border-line-soft bg-[#f6f2e7] px-5 py-2.5 text-[11px] text-ink-soft">
            OCR starts automatically as soon as the upload finishes. Your file is stored only on
            this machine.
          </div>
        </div>
      )}

      <div className="mt-3">
        <AutoRotateToggle checked={autoRotate} onChange={updateAutoRotate} disabled={uploading} />
      </div>

      {error ? (
        <p className="mt-2.5 text-[12px] font-medium text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
