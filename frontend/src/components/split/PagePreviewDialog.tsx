import { useEffect, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  FileWarning,
  LoaderCircle,
  RotateCcw,
  RotateCw,
  Undo2,
} from "lucide-react";
import { previewUrl } from "@/api/client";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { clamp, cn } from "@/lib/utils";

interface PagePreviewDialogProps {
  documentId: string;
  filename: string;
  page: number | null;
  pageCount: number;
  imageVersion: string;
  rotation: number;
  rotating?: boolean;
  ocrPending?: boolean;
  ocrError?: string | null;
  onPageChange: (page: number) => void;
  onRotate: (rotation: number) => void;
  onRetryOcr?: () => void;
  onClose: () => void;
}

export function PagePreviewDialog({
  documentId,
  filename,
  page,
  pageCount,
  imageVersion,
  rotation,
  rotating = false,
  ocrPending = false,
  ocrError = null,
  onPageChange,
  onRotate,
  onRetryOcr,
  onClose,
}: PagePreviewDialogProps) {
  const open = page != null;

  useEffect(() => {
    if (page == null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft" && page > 1) {
        event.preventDefault();
        onPageChange(page - 1);
      } else if (event.key === "ArrowRight" && page < pageCount) {
        event.preventDefault();
        onPageChange(page + 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [page, pageCount, onPageChange]);

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={`Page ${page ?? ""}`}
      description={`${filename} · use ← and → to move between pages`}
      className="max-w-5xl"
      contentClassName="overflow-hidden bg-[#e9e4d8]"
      footer={
        <>
          <span className="mr-auto text-[10.5px] tabular-nums text-ink-faint">
            {page ? page.toLocaleString() : 0} / {pageCount.toLocaleString()}
          </span>
          <Button
            variant="secondary"
            size="sm"
            disabled={!page || page <= 1}
            onClick={() => page && onPageChange(clamp(page - 1, 1, pageCount))}
          >
            <ChevronLeft className="size-4" />
            Previous
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={!page || page >= pageCount}
            onClick={() => page && onPageChange(clamp(page + 1, 1, pageCount))}
          >
            Next
            <ChevronRight className="size-4" />
          </Button>
          <Button variant="primary" size="sm" onClick={onClose}>
            Done
          </Button>
        </>
      }
    >
      <div className="flex min-h-[320px] items-center justify-center p-4 sm:p-6">
        {page ? (
          <PreviewImage
            key={`${documentId}-${page}`}
            documentId={documentId}
            page={page}
            imageVersion={imageVersion}
            rotation={rotation}
            rotating={rotating}
            ocrPending={ocrPending}
            ocrError={ocrError}
            onRotate={onRotate}
            onRetryOcr={onRetryOcr}
          />
        ) : null}
      </div>
    </Modal>
  );
}

function PreviewImage({
  documentId,
  page,
  imageVersion,
  rotation,
  rotating,
  ocrPending,
  ocrError,
  onRotate,
  onRetryOcr,
}: {
  documentId: string;
  page: number;
  imageVersion: string;
  rotation: number;
  rotating: boolean;
  ocrPending: boolean;
  ocrError: string | null;
  onRotate: (rotation: number) => void;
  onRetryOcr?: () => void;
}) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  return (
    <div className="relative flex min-h-[300px] w-full items-center justify-center">
      <div className="absolute right-2 top-2 z-10 flex items-center gap-0.5 rounded-lg border border-line bg-surface/95 p-1 shadow-card backdrop-blur-[2px] sm:right-4 sm:top-4">
        <button
          type="button"
          onClick={() => onRotate((rotation + 270) % 360)}
          disabled={rotating || ocrPending}
          aria-label="Rotate page left 90 degrees"
          title={ocrPending ? "Wait for OCR to finish" : "Rotate left 90°"}
          className="grid size-8 place-items-center rounded-md text-ink-soft transition-colors hover:bg-paper-deep hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
        >
          <RotateCcw className="size-4" />
        </button>
        <span className="min-w-7 text-center text-[10px] font-medium tabular-nums text-ink-faint">
          {rotation}°
        </span>
        <button
          type="button"
          onClick={() => onRotate((rotation + 90) % 360)}
          disabled={rotating || ocrPending}
          aria-label="Rotate page right 90 degrees"
          title={ocrPending ? "Wait for OCR to finish" : "Rotate right 90°"}
          className="grid size-8 place-items-center rounded-md text-ink-soft transition-colors hover:bg-paper-deep hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
        >
          <RotateCw className="size-4" />
        </button>
        <button
          type="button"
          onClick={() => onRotate(0)}
          disabled={rotating || ocrPending || rotation === 0}
          aria-label="Reset page rotation"
          title={ocrPending ? "Wait for OCR to finish" : "Reset rotation"}
          className="grid size-8 place-items-center rounded-md text-ink-soft transition-colors hover:bg-paper-deep hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Undo2 className="size-4" />
        </button>
      </div>

      {ocrPending ? (
        <div className="absolute bottom-2 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full border border-[#b7d2df] bg-[#f1f7fa]/95 px-3 py-1.5 text-[10.5px] font-medium text-info shadow-card backdrop-blur-[2px]">
          <LoaderCircle className="size-3.5 animate-spin" />
          Updating OCR for this page…
        </div>
      ) : null}
      {ocrError && !ocrPending ? (
        <div className="absolute bottom-2 left-1/2 z-10 flex max-w-[min(92%,32rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-lg border border-[#efb8b2] bg-[#fdf4f2]/95 px-3 py-1.5 text-[10.5px] font-medium text-danger shadow-card backdrop-blur-[2px]">
          <FileWarning className="size-3.5 shrink-0" />
          <span>OCR update failed.</span>
          {onRetryOcr ? (
            <button
              type="button"
              onClick={onRetryOcr}
              className="rounded border border-[#e8b6b0] bg-surface px-1.5 py-0.5 text-[10px] font-semibold text-danger transition-colors hover:bg-danger-soft"
            >
              Retry OCR
            </button>
          ) : null}
        </div>
      ) : null}

      {!loaded && !failed ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-ink-faint">
          <LoaderCircle className="size-5 animate-spin" />
          <span className="text-[11px]">Rendering page {page}…</span>
        </div>
      ) : null}
      {failed ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-line bg-surface px-8 py-10 text-ink-soft shadow-card">
          <FileWarning className="size-7 text-ink-faint" />
          <p className="text-[12px] font-medium">The page preview could not be loaded.</p>
          <p className="text-[10.5px] text-ink-faint">The source PDF may be unavailable.</p>
        </div>
      ) : (
        <img
          src={previewUrl(documentId, page, imageVersion)}
          alt={`Page ${page} of the scanned document`}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          className={cn(
            "max-h-[70vh] w-auto max-w-full rounded-[2px] border border-[#cfc7b6] bg-white object-contain shadow-[0_2px_4px_rgb(60_50_30/0.12),0_18px_36px_-18px_rgb(60_50_30/0.45)] transition-opacity duration-200",
            loaded ? "opacity-100" : "opacity-0",
          )}
        />
      )}
    </div>
  );
}
