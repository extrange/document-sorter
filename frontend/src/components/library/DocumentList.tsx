import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, FilePlus2, FileText, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { getErrorMessage } from "@/api/client";
import { useDeleteDocument } from "@/api/hooks";
import type { DocumentSummary } from "@/api/types";
import { OcrStatusBadge } from "@/components/library/OcrStatusBadge";
import { isOcrActive } from "@/components/library/ocrStatus";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState, ErrorState } from "@/components/ui/StatePanels";
import { Skeleton } from "@/components/ui/Skeleton";
import { Tooltip } from "@/components/ui/Tooltip";
import { cn, formatBytes, formatDate, pluralize } from "@/lib/utils";

interface DocumentListProps {
  documents: DocumentSummary[];
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  onUploadClick: () => void;
}

function openRoute(document: DocumentSummary): string {
  return document.ocr.status === "done"
    ? `/documents/${document.id}/split`
    : `/documents/${document.id}/ocr`;
}

function continueLabel(document: DocumentSummary): string {
  switch (document.ocr.status) {
    case "done":
      return "Open split";
    case "running":
      return "View OCR";
    case "queued":
      return "View queue";
    case "failed":
      return "Retry OCR";
    case "cancelled":
      return "Resume OCR";
    default:
      return "Start OCR";
  }
}

export function DocumentList({
  documents,
  loading,
  error,
  onRetry,
  onUploadClick,
}: DocumentListProps) {
  const navigate = useNavigate();
  const deleteMutation = useDeleteDocument();
  const [deleteTarget, setDeleteTarget] = useState<DocumentSummary | null>(null);

  const confirmDelete = () => {
    if (!deleteTarget) return;
    deleteMutation.mutate(deleteTarget.id, {
      onSuccess: () => {
        setDeleteTarget(null);
      },
      onError: (mutationError) => {
        toast.error("Could not delete document", {
          description: getErrorMessage(mutationError),
        });
      },
    });
  };

  if (loading) {
    return (
      <div className="overflow-hidden rounded-xl border border-line bg-surface shadow-card">
        {[0, 1, 2].map((row) => (
          <div
            key={row}
            className="flex items-center gap-4 border-b border-line-soft px-5 py-4 last:border-b-0"
          >
            <Skeleton className="size-10 rounded-lg" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3.5 w-56 max-w-[45%]" />
              <Skeleton className="h-3 w-36" />
            </div>
            <Skeleton className="h-6 w-24 rounded-full" />
            <Skeleton className="h-8 w-24" />
          </div>
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <ErrorState
        title="Could not load the library"
        message={getErrorMessage(error)}
        onRetry={onRetry}
      />
    );
  }

  if (!documents.length) {
    return (
      <EmptyState
        icon={<FilePlus2 className="size-5" />}
        title="The library is empty"
        description="Upload your first scanned PDF to start OCR and split it into clean subdocuments."
        action={
          <Button variant="primary" onClick={onUploadClick}>
            <FilePlus2 className="size-4" />
            Upload a PDF
          </Button>
        }
      />
    );
  }

  return (
    <>
      <div className="overflow-hidden rounded-xl border border-line bg-surface shadow-card">
        <div className="hidden items-center gap-4 border-b border-line-soft bg-[#f8f5ec] px-5 py-2.5 text-[10px] font-semibold uppercase tracking-[0.15em] text-ink-faint lg:flex">
          <span className="w-10" aria-hidden="true" />
          <span className="flex-1">Document</span>
          <span className="w-[140px]">OCR status</span>
          <span className="w-[80px] text-right">Pages</span>
          <span className="w-[96px] text-right">Added</span>
          <span className="w-[150px]" aria-hidden="true" />
        </div>
        <div className="divide-y divide-line-soft">
          {documents.map((document) => {
            const active = isOcrActive(document.ocr.status);
            const route = openRoute(document);
            return (
              <div
                key={document.id}
                onClick={() => navigate(route)}
                className="group relative flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-3 px-4 py-4 transition-colors hover:bg-[#fbf8f0] sm:px-5 md:flex-nowrap"
              >
                <span
                  className={cn(
                    "grid size-10 shrink-0 place-items-center rounded-lg border",
                    document.ocr.status === "failed"
                      ? "border-[#e7b6b0] bg-danger-soft text-danger"
                      : "border-line bg-[#f6f1e5] text-[#6b766e]",
                  )}
                >
                  <FileText className="size-[18px]" strokeWidth={1.7} />
                </span>

                <div className="min-w-[180px] flex-1">
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      navigate(route);
                    }}
                    className="block max-w-full truncate text-left text-[13.5px] font-semibold text-ink transition-colors hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    title={document.filename}
                  >
                    {document.filename}
                  </button>
                  <p className="mt-0.5 text-[11px] text-ink-faint">
                    {document.page_count.toLocaleString()} {pluralize(document.page_count, "page")}{" "}
                    · {formatBytes(document.size_bytes)} · {document.document_count}{" "}
                    {pluralize(document.document_count, "subdocument")}
                  </p>
                  <div className="mt-1.5 lg:hidden">
                    <OcrStatusBadge ocr={document.ocr} showProgress />
                  </div>
                </div>

                <div className="hidden w-[140px] shrink-0 lg:block">
                  <OcrStatusBadge ocr={document.ocr} showProgress />
                  {active ? (
                    <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-[#e9e3d6]">
                      <div
                        className={cn(
                          "h-full rounded-full transition-[width] duration-500",
                          document.ocr.phase === "orientation" || document.ocr.phase === "preparing"
                            ? "bg-info"
                            : "bg-accent",
                        )}
                        style={{ width: `${Math.max(2, document.ocr.progress * 100)}%` }}
                      />
                    </div>
                  ) : null}
                </div>

                <div className="hidden w-[80px] shrink-0 text-right text-[12px] tabular-nums text-ink-soft lg:block">
                  {document.page_count.toLocaleString()}
                </div>
                <div className="hidden w-[96px] shrink-0 text-right text-[11px] text-ink-soft lg:block">
                  {formatDate(document.created_at)}
                </div>

                <div className="ml-auto flex w-full shrink-0 items-center justify-end gap-1.5 lg:w-[150px]">
                  <Button
                    variant="secondary"
                    size="sm"
                    className="flex-1 lg:flex-none"
                    onClick={(event) => {
                      event.stopPropagation();
                      navigate(route);
                    }}
                  >
                    {continueLabel(document)}
                    <ArrowRight className="size-3.5" />
                  </Button>
                  <Tooltip content="Delete document">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="text-ink-faint hover:text-danger"
                      aria-label={`Delete ${document.filename}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        setDeleteTarget(document);
                      }}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </Tooltip>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Delete this document?"
        description={
          deleteTarget
            ? `“${deleteTarget.filename}” and its OCR and split data will be permanently deleted. If OCR is running, cancel it first.`
            : ""
        }
        confirmLabel="Delete document"
        onConfirm={confirmDelete}
        loading={deleteMutation.isPending}
      />
    </>
  );
}
