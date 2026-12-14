import { useCallback, useMemo, useRef } from "react";
import { Navigate, Outlet, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, CalendarDays, FileText, LoaderCircle, Layers3 } from "lucide-react";
import { getErrorMessage } from "@/api/client";
import { useDocument } from "@/api/hooks";
import { DocumentWorkspaceContext } from "@/components/layout/DocumentContext";
import { Stepper } from "@/components/layout/Stepper";
import { TopBar } from "@/components/layout/TopBar";
import { OcrStatusBadge } from "@/components/library/OcrStatusBadge";
import { Button } from "@/components/ui/Button";
import { ErrorState } from "@/components/ui/StatePanels";
import { Skeleton } from "@/components/ui/Skeleton";
import { formatBytes, formatDate, pluralize } from "@/lib/utils";

export function DocumentLayout() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const query = useDocument(id);
  const flushRef = useRef<(() => Promise<boolean>) | null>(null);

  const registerFlush = useCallback((handler: (() => Promise<boolean>) | null) => {
    flushRef.current = handler;
  }, []);

  const flush = useCallback(async () => {
    if (!flushRef.current) return true;
    return flushRef.current();
  }, []);

  const contextValue = useMemo(() => ({ registerFlush, flush }), [registerFlush, flush]);

  const goLibrary = async () => {
    await flush();
    navigate("/");
  };

  if (!id) {
    return <Navigate to="/" replace />;
  }

  if (query.isPending) {
    return (
      <div className="min-h-screen bg-paper">
        <TopBar />
        <div className="border-b border-line bg-surface-muted/70">
          <div className="mx-auto max-w-[1560px] px-4 py-5 sm:px-6">
            <Skeleton className="h-3 w-20" />
            <div className="mt-3 flex items-end justify-between gap-6">
              <div>
                <Skeleton className="h-7 w-80 max-w-[70vw]" />
                <Skeleton className="mt-3 h-3.5 w-64" />
              </div>
              <Skeleton className="hidden h-9 w-[360px] md:block" />
            </div>
          </div>
        </div>
        <div className="mx-auto max-w-[1280px] px-6 py-10">
          <div className="flex flex-col items-center gap-3 text-ink-faint">
            <LoaderCircle className="size-5 animate-spin" />
            <p className="text-xs">Opening document…</p>
          </div>
        </div>
      </div>
    );
  }

  if (query.isError || !query.data) {
    const message = query.error
      ? getErrorMessage(query.error)
      : "This document could not be found. It may have been deleted.";
    return (
      <div className="min-h-screen bg-paper">
        <TopBar />
        <div className="mx-auto max-w-3xl px-6 py-16">
          <ErrorState
            title="Document unavailable"
            message={message}
            onRetry={() => void query.refetch()}
          />
          <div className="mt-4 text-center">
            <Button variant="ghost" onClick={() => navigate("/")}>
              <ArrowLeft className="size-4" />
              Back to library
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const document = query.data;
  const documentsLabel = `${document.document_count} ${pluralize(document.document_count, "subdocument")}`;

  return (
    <DocumentWorkspaceContext.Provider value={contextValue}>
      <div className="min-h-screen bg-paper">
        <TopBar />
        <div className="border-b border-line bg-[linear-gradient(180deg,#faf7ef_0%,#f5f1e6_100%)]">
          <div className="mx-auto w-full max-w-[1560px] px-4 pt-3.5 pb-4 sm:px-6">
            <button
              type="button"
              onClick={() => void goLibrary()}
              className="group inline-flex items-center gap-1.5 rounded-md text-[11px] font-medium text-ink-soft transition-colors hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <ArrowLeft className="size-3.5 transition-transform group-hover:-translate-x-0.5" />
              Library
            </button>

            <div className="mt-2.5 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
              <div className="flex min-w-0 items-start gap-3">
                <span className="mt-0.5 grid size-10 shrink-0 place-items-center rounded-lg border border-line bg-surface text-accent shadow-card">
                  <FileText className="size-5" strokeWidth={1.7} />
                </span>
                <div className="min-w-0">
                  <h1
                    className="truncate font-display text-[26px] font-semibold leading-tight tracking-[-0.01em] text-ink"
                    title={document.filename}
                  >
                    {document.filename}
                  </h1>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-ink-soft">
                    <span className="inline-flex items-center gap-1">
                      <Layers3 className="size-3.5 text-ink-faint" />
                      {document.page_count.toLocaleString()}{" "}
                      {pluralize(document.page_count, "page")}
                    </span>
                    <span className="text-line" aria-hidden="true">
                      •
                    </span>
                    <span>{formatBytes(document.size_bytes)}</span>
                    <span className="text-line" aria-hidden="true">
                      •
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <CalendarDays className="size-3.5 text-ink-faint" />
                      {formatDate(document.created_at)}
                    </span>
                    <span className="text-line" aria-hidden="true">
                      •
                    </span>
                    <span>{documentsLabel}</span>
                    <OcrStatusBadge ocr={document.ocr} />
                  </div>
                </div>
              </div>
              <div className="shrink-0">
                <Stepper document={document} />
              </div>
            </div>
          </div>
        </div>

        <main>
          <Outlet />
        </main>
      </div>
    </DocumentWorkspaceContext.Provider>
  );
}
