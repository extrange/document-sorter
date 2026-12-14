import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, FileWarning, LoaderCircle } from "lucide-react";
import { previewUrl } from "@/api/client";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { clamp, cn } from "@/lib/utils";

interface PagePreviewDialogProps {
  documentId: string;
  filename: string;
  page: number | null;
  pageCount: number;
  onPageChange: (page: number) => void;
  onClose: () => void;
}

export function PagePreviewDialog({
  documentId,
  filename,
  page,
  pageCount,
  onPageChange,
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
          <PreviewImage key={`${documentId}-${page}`} documentId={documentId} page={page} />
        ) : null}
      </div>
    </Modal>
  );
}

function PreviewImage({ documentId, page }: { documentId: string; page: number }) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  return (
    <div className="relative flex min-h-[300px] w-full items-center justify-center">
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
          src={previewUrl(documentId, page)}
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
