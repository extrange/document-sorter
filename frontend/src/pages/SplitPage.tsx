import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, LoaderCircle, Plus } from "lucide-react";
import { toast } from "sonner";
import { getErrorMessage } from "@/api/client";
import {
  queryKeys,
  useDocument,
  useRetryPageOcr,
  useRotatePages,
  useSetPageRotation,
} from "@/api/hooks";
import type { PageRotationMode, Segment } from "@/api/types";
import { DocumentDrawer } from "@/components/split/DocumentDrawer";
import { DocumentSidebar } from "@/components/split/DocumentSidebar";
import { PageGrid } from "@/components/split/PageGrid";
import { PagePreviewDialog } from "@/components/split/PagePreviewDialog";
import { SelectionBar } from "@/components/split/SelectionBar";
import { SplitSubheader } from "@/components/split/SplitSubheader";
import {
  PAGE_CARD_SIZE_STORAGE_KEY,
  isPageCardSize,
  type PageCardSize,
  type SplitFilter,
  type SplitView,
} from "@/components/split/types";
import { ValidationDialog } from "@/components/split/ValidationDialog";
import { YamlDialog } from "@/components/split/YamlDialog";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorState, LockedState } from "@/components/ui/StatePanels";
import { Skeleton } from "@/components/ui/Skeleton";
import { useDocumentWorkspace } from "@/components/layout/DocumentContext";
import { OcrStatusBadge } from "@/components/library/OcrStatusBadge";
import { useSplitDraft } from "@/hooks/useSplitDraft";
import {
  addEmptyDocument,
  analyzeSplit,
  assignPages,
  assignPagesToNewDocument,
  deleteDocument,
  excludePages,
  extractFirstPage,
  mergeWithNext,
  moveDocument,
  restoreExcludedPages,
  splitDocumentAt,
  unassignPages,
  updateDocumentTitle,
} from "@/lib/split";
import { cn, pluralize } from "@/lib/utils";

interface JumpTarget {
  page: number;
  token: number;
}

interface YamlDialogState {
  mode: "import" | "export";
  nonce: number;
}

export function SplitPage() {
  const { id = "" } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const query = useDocument(id);
  const queryClient = useQueryClient();
  const workspace = useDocumentWorkspace();
  const draft = useSplitDraft(query.data);
  const { split, update, flush, replaceFromServer, retry, saveStatus, saveError } = draft;
  const setPageRotation = useSetPageRotation();
  const retryPageOcr = useRetryPageOcr();
  const rotatePages = useRotatePages();

  const [view, setView] = useState<SplitView>("source");
  const [filter, setFilter] = useState<SplitFilter>({ kind: "all" });
  const [selectedPages, setSelectedPages] = useState<Set<number>>(() => new Set());
  const [anchorPage, setAnchorPage] = useState<number | null>(null);
  const [previewPage, setPreviewPage] = useState<number | null>(null);
  const [validationOpen, setValidationOpen] = useState(false);
  const [yamlDialog, setYamlDialog] = useState<YamlDialogState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Segment | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [jumpTarget, setJumpTarget] = useState<JumpTarget | null>(null);
  const [cardSize, setCardSize] = useState<PageCardSize>(() => {
    try {
      const stored = window.localStorage.getItem(PAGE_CARD_SIZE_STORAGE_KEY);
      return isPageCardSize(stored) ? stored : "small";
    } catch {
      return "small";
    }
  });
  const [currentPage, setCurrentPage] = useState<number | null>(null);
  const [activeDocumentId, setActiveDocumentId] = useState<string | null>(null);
  const [sidebarFocus, setSidebarFocus] = useState<{
    documentId: string | null;
    token: number;
  }>({ documentId: null, token: 0 });
  const [sidebarSync, setSidebarSync] = useState<{
    documentId: string | null;
    token: number;
  }>(() => ({ documentId: null, token: 0 }));
  const [gridScrollTarget, setGridScrollTarget] = useState<{
    page: number | null;
    token: number;
  }>(() => ({ page: null, token: 0 }));
  const lastSidebarSyncAtRef = useRef(0);
  const lastSidebarSyncDocRef = useRef<string | null>(null);
  const seenSaveError = useRef<string | null>(null);
  const viewportContextRef = useRef<{ page: number | null; documentId: string | null }>({
    page: null,
    documentId: null,
  });

  const doc = query.data;
  const pageCount = doc?.page_count ?? 0;
  const documents = useMemo(() => split?.documents ?? [], [split]);
  const pageRotations = doc?.page_rotations;
  const selectedRotationBlocked = Boolean(
    doc?.page_ocr.pending_pages.some((page) => selectedPages.has(page)),
  );
  const canResetSelectionRotation = [...selectedPages].some(
    (page) => (pageRotations?.[String(page)] ?? 0) !== 0,
  );
  const imageVersion = useMemo(() => {
    if (!pageRotations) return "0";
    const entries = Object.entries(pageRotations).sort(
      ([left], [right]) => Number(left) - Number(right),
    );
    return entries.length
      ? entries.map(([page, rotation]) => `${page}:${rotation}`).join(",")
      : "0";
  }, [pageRotations]);
  const analysis = useMemo(
    () => (split ? analyzeSplit(split, pageCount) : null),
    [split, pageCount],
  );

  const effectiveFilter: SplitFilter =
    filter.kind === "document" && !documents.some((item) => item.id === filter.documentId)
      ? { kind: "all" }
      : filter;
  const selectedDocumentId =
    effectiveFilter.kind === "document" ? effectiveFilter.documentId : undefined;
  const currentDocument = activeDocumentId
    ? (documents.find((item) => item.id === activeDocumentId) ?? null)
    : null;
  const currentDocumentIndex = currentDocument
    ? documents.findIndex((item) => item.id === currentDocument.id)
    : selectedDocumentId
      ? documents.findIndex((item) => item.id === selectedDocumentId)
      : -1;

  useEffect(() => {
    try {
      window.localStorage.setItem(PAGE_CARD_SIZE_STORAGE_KEY, cardSize);
    } catch {
      // Card size persistence is optional.
    }
  }, [cardSize]);

  useEffect(() => {
    const register = workspace?.registerFlush;
    if (!register) return;
    register(flush);
    return () => register(null);
  }, [workspace, flush]);

  useEffect(() => {
    if (!sidebarOpen) return;
    const closeAtDesktop = () => {
      if (window.innerWidth >= 1280) setSidebarOpen(false);
    };
    window.addEventListener("resize", closeAtDesktop);
    return () => window.removeEventListener("resize", closeAtDesktop);
  }, [sidebarOpen]);

  useEffect(() => {
    if (!jumpTarget) return;
    const scrollTimer = window.setTimeout(() => {
      globalThis.document
        .getElementById(`page-${jumpTarget.page}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 80);
    const clearTimer = window.setTimeout(() => setJumpTarget(null), 2_500);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
  }, [jumpTarget]);

  useEffect(() => {
    if (saveStatus === "error" && saveError && seenSaveError.current !== saveError) {
      seenSaveError.current = saveError;
      toast.error("Split changes are not saved", { description: saveError });
    }
    if (saveStatus !== "error") seenSaveError.current = null;
  }, [saveStatus, saveError]);

  const jumpToPage = useCallback((page: number) => {
    setView("source");
    setFilter({ kind: "all" });
    setCurrentPage(page);
    viewportContextRef.current = { page, documentId: viewportContextRef.current.documentId };
    setJumpTarget({ page, token: Date.now() });
  }, []);

  const handleViewportChange = useCallback(
    ({ page, documentId }: { page: number | null; documentId: string | null }) => {
      const previous = viewportContextRef.current;
      if (previous.page === page && previous.documentId === documentId) return;
      const previousDocumentId = previous.documentId;
      viewportContextRef.current = { page, documentId };
      setCurrentPage(page);
      setActiveDocumentId(documentId);
      if (
        documentId &&
        documentId !== previousDocumentId &&
        Date.now() - lastSidebarSyncAtRef.current > 1500
      ) {
        setSidebarSync((current) => ({ documentId, token: current.token + 1 }));
      }
    },
    [],
  );

  const handleSidebarScrollSettled = useCallback(
    (documentId: string) => {
      const now = Date.now();
      if (
        lastSidebarSyncDocRef.current === documentId &&
        now - lastSidebarSyncAtRef.current < 3000
      ) {
        return;
      }
      if (viewportContextRef.current.documentId === documentId) return;
      const pages =
        analysis?.pagesForDocument.get(documentId) ??
        documents.find((item) => item.id === documentId)?.pages ??
        [];
      if (!pages.length) return;
      lastSidebarSyncAtRef.current = now;
      lastSidebarSyncDocRef.current = documentId;
      setActiveDocumentId(documentId);
      setGridScrollTarget({ page: Math.min(...pages), token: Date.now() });
    },
    [analysis, documents],
  );

  const jumpToDocument = (documentId: string) => {
    const target = documents.find((item) => item.id === documentId);
    if (!target) return;
    const pages = analysis?.pagesForDocument.get(documentId) ?? target.pages;
    const firstPage = pages.length ? Math.min(...pages) : null;
    setActiveDocumentId(documentId);
    setSidebarFocus((current) => ({ documentId, token: current.token + 1 }));
    setCurrentPage(firstPage);
    viewportContextRef.current = { page: firstPage, documentId };
    if (firstPage != null) {
      setView("source");
      setFilter({ kind: "all" });
      setJumpTarget({ page: firstPage, token: Date.now() });
    } else {
      setView("source");
      setFilter({ kind: "document", documentId });
    }
  };

  const jumpToAdjacentDocument = (direction: -1 | 1) => {
    if (!documents.length) return;
    const baseIndex = currentDocumentIndex >= 0 ? currentDocumentIndex : direction > 0 ? -1 : 0;
    const nextIndex = Math.min(documents.length - 1, Math.max(0, baseIndex + direction));
    const target = documents[nextIndex];
    if (target) jumpToDocument(target.id);
  };

  const selectPage = (page: number) => {
    setSelectedPages(new Set([page]));
    setAnchorPage(page);
  };

  const selectRangeToPage = (page: number) => {
    if (anchorPage == null) {
      selectPage(page);
      return;
    }
    const from = Math.min(anchorPage, page);
    const to = Math.max(anchorPage, page);
    setSelectedPages((current) => {
      const next = new Set(current);
      for (let candidate = from; candidate <= to; candidate += 1) next.add(candidate);
      return next;
    });
  };

  const handlePageClick = (page: number, event: MouseEvent<HTMLButtonElement>) => {
    const additive = event.metaKey || event.ctrlKey;
    const range = event.shiftKey;
    setSelectedPages((current) => {
      const next = new Set(current);
      if (range && anchorPage != null) {
        const from = Math.min(anchorPage, page);
        const to = Math.max(anchorPage, page);
        for (let candidate = from; candidate <= to; candidate += 1) next.add(candidate);
      } else if (additive) {
        if (next.has(page)) next.delete(page);
        else next.add(page);
      } else if (next.size === 1 && next.has(page)) {
        next.clear();
      } else {
        next.clear();
        next.add(page);
      }
      return next;
    });
    if (!range) setAnchorPage(page);
  };

  const clearSelection = () => {
    setSelectedPages(new Set());
    setAnchorPage(null);
  };

  const renameDocument = (documentId: string, title: string) => {
    update((current) => updateDocumentTitle(current, documentId, title));
  };

  const addDocument = () => {
    update((current) => addEmptyDocument(current));
  };

  const mergeDocument = (documentId: string) => {
    update((current) => mergeWithNext(current, documentId));
  };

  const moveDocumentBy = (documentId: string, direction: -1 | 1) => {
    update((current) => moveDocument(current, documentId, direction));
  };

  const splitFirst = (documentId: string) => {
    update((current) => extractFirstPage(current, documentId));
  };

  const splitAt = (documentId: string, page: number) => {
    update((current) => splitDocumentAt(current, documentId, page));
    clearSelection();
  };

  const restorePages = (pages: number[]) => {
    update((current) => restoreExcludedPages(current, pages));
  };

  const restorePage = (page: number) => {
    restorePages([page]);
  };

  const assignSelection = (documentId: string) => {
    const pages = [...selectedPages];
    if (!pages.length) return;
    update((current) => assignPages(current, pages, documentId));
    clearSelection();
  };

  const moveSelectionToNew = () => {
    const pages = [...selectedPages].sort((a, b) => a - b);
    if (!pages.length) return;
    update((current) => assignPagesToNewDocument(current, pages));
    clearSelection();
  };

  const excludeSelection = () => {
    const pages = [...selectedPages];
    if (!pages.length) return;
    update((current) => excludePages(current, pages));
    clearSelection();
  };

  const unassignSelection = () => {
    const pages = [...selectedPages];
    if (!pages.length) return;
    update((current) => unassignPages(current, pages));
    clearSelection();
  };

  const rotateSelection = (mode: PageRotationMode) => {
    const pages = [...selectedPages].sort((left, right) => left - right);
    if (!pages.length) return;
    rotatePages.mutate(
      { id, pages, mode },
      {
        onError: (error) => {
          toast.error("Could not rotate the selected pages", {
            description: getErrorMessage(error),
          });
        },
      },
    );
  };

  const selectDocument = (documentId: string) => {
    setFilter((current) =>
      current.kind === "document" && current.documentId === documentId
        ? { kind: "all" }
        : { kind: "document", documentId },
    );
  };

  const confirmDeleteDocument = () => {
    if (!deleteTarget) return;
    update((current) => deleteDocument(current, deleteTarget.id));
    if (filter.kind === "document" && filter.documentId === deleteTarget.id) {
      setFilter({ kind: "all" });
    }
    setDeleteTarget(null);
  };

  const goReview = async () => {
    const ok = await flush();
    if (!ok) {
      toast.error("Fix the save error before reviewing", {
        description: "Your latest changes are still only in this browser.",
      });
      return;
    }
    navigate(`/documents/${id}/review`);
  };

  const openExport = async () => {
    const ok = await flush();
    if (!ok) {
      toast.error("Could not save the split before exporting YAML");
      return;
    }
    queryClient.removeQueries({ queryKey: queryKeys.splitYaml(id) });
    setYamlDialog({ mode: "export", nonce: Date.now() });
  };

  const retrySave = () => {
    retry();
  };

  const rotatePreviewPage = (rotation: number) => {
    if (!previewPage) return;
    const page = previewPage;
    setPageRotation.mutate(
      { id, page, rotation },
      {
        onError: (error) => {
          toast.error("Could not rotate the page", { description: getErrorMessage(error) });
        },
      },
    );
  };

  const retryPreviewOcr = () => {
    if (!previewPage) return;
    const page = previewPage;
    retryPageOcr.mutate(
      { id, page },
      {
        onError: (error) => {
          toast.error("Could not refresh page OCR", { description: getErrorMessage(error) });
        },
      },
    );
  };

  if (query.isError) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <ErrorState
          title="Could not open the split workspace"
          message={getErrorMessage(query.error)}
          onRetry={() => void query.refetch()}
        />
      </div>
    );
  }

  if (!doc) {
    return (
      <div className="mx-auto max-w-[1560px] px-4 py-8 sm:px-6">
        <Skeleton className="h-10 w-full" />
        <div className="mt-5 grid gap-5 xl:grid-cols-[288px_minmax(0,1fr)]">
          <div className="space-y-2">
            {[0, 1, 2].map((item) => (
              <Skeleton key={item} className="h-36 w-full rounded-lg" />
            ))}
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(124px,1fr))] gap-2.5">
            {Array.from({ length: 12 }, (_, index) => (
              <Skeleton key={index} className="aspect-[0.72] w-full rounded-lg" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (doc.ocr.status !== "done") {
    const running = doc.ocr.status === "running" || doc.ocr.status === "queued";
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <LockedState
          title="Finish OCR before splitting"
          description={
            running
              ? `OCR is still running (${doc.ocr.pages_done.toLocaleString()} of ${doc.ocr.pages_to_ocr.toLocaleString()} scanned pages). The page workspace unlocks as soon as the searchable PDF is ready.`
              : doc.ocr.status === "failed"
                ? "The OCR job failed, so there is no searchable PDF to split yet. Retry OCR to continue."
                : "Splitting uses the searchable OCR PDF. Run OCR on this document first, then come back to shape the subdocuments."
          }
          action={
            <>
              <OcrStatusBadge ocr={doc.ocr} showProgress />
              <Button variant="primary" onClick={() => navigate(`/documents/${id}/ocr`)}>
                {doc.ocr.status === "failed"
                  ? "Retry OCR"
                  : running
                    ? "View OCR progress"
                    : "Go to OCR"}
              </Button>
              <Button variant="ghost" onClick={() => navigate("/")}>
                Back to library
              </Button>
            </>
          }
        />
      </div>
    );
  }

  if (!split || !analysis) {
    return (
      <div className="mx-auto flex max-w-3xl items-center gap-3 px-6 py-16 text-ink-faint">
        <LoaderCircle className="size-4 animate-spin" />
        <span className="text-sm">Preparing page workspace…</span>
      </div>
    );
  }

  const pageLabel =
    effectiveFilter.kind === "all"
      ? "All pages"
      : effectiveFilter.kind === "document"
        ? documents.find((item) => item.id === effectiveFilter.documentId)?.title || "Document"
        : effectiveFilter.kind === "missing"
          ? "Missing pages"
          : effectiveFilter.kind === "duplicates"
            ? "Duplicate pages"
            : "Excluded pages";

  const visibleCount =
    effectiveFilter.kind === "all"
      ? pageCount
      : effectiveFilter.kind === "missing"
        ? analysis.missingPages.length
        : effectiveFilter.kind === "duplicates"
          ? analysis.duplicatePages.length
          : effectiveFilter.kind === "excluded"
            ? analysis.excludedCount
            : (documents.find((item) => item.id === effectiveFilter.documentId)?.pages.length ?? 0);

  return (
    <div className="min-h-[calc(100vh-14rem)]">
      <SplitSubheader
        documents={documents}
        analysis={analysis}
        pageCount={pageCount}
        saveStatus={saveStatus}
        saveError={saveError}
        onRetrySave={retrySave}
        view={view}
        onViewChange={setView}
        cardSize={cardSize}
        onCardSizeChange={setCardSize}
        currentPage={currentPage}
        currentDocument={currentDocument}
        currentDocumentIndex={currentDocumentIndex}
        onJumpDocument={jumpToDocument}
        onPreviousDocument={() => jumpToAdjacentDocument(-1)}
        onNextDocument={() => jumpToAdjacentDocument(1)}
        filter={effectiveFilter}
        onFilterChange={setFilter}
        onJump={jumpToPage}
        onOpenValidation={() => setValidationOpen(true)}
        onOpenImport={() => setYamlDialog({ mode: "import", nonce: Date.now() })}
        onOpenExport={() => void openExport()}
        onReview={() => void goReview()}
        onToggleSidebar={() => setSidebarOpen((open) => !open)}
        sidebarOpen={sidebarOpen}
      />

      <div
        className={cn(
          "mx-auto w-full max-w-[1560px] px-4 pt-4 sm:px-6",
          selectedPages.size ? "pb-28" : "pb-10",
        )}
      >
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[288px_minmax(0,1fr)]">
          <div className="hidden xl:block xl:self-start xl:sticky xl:top-[238px] xl:h-[calc(100vh-254px)]">
            <DocumentSidebar
              documentId={doc.id}
              documents={documents}
              analysis={analysis}
              imageVersion={imageVersion}
              selectedDocumentId={selectedDocumentId}
              activeDocumentId={activeDocumentId}
              focusDocumentId={sidebarFocus.documentId}
              focusToken={sidebarFocus.token}
              syncDocumentId={sidebarSync.documentId}
              syncToken={sidebarSync.token}
              onListScrollSettled={handleSidebarScrollSettled}
              onSelectDocument={selectDocument}
              onAdd={addDocument}
              onRename={renameDocument}
              onMerge={mergeDocument}
              onMove={moveDocumentBy}
              onSplitFirst={splitFirst}
              onDelete={setDeleteTarget}
            />
          </div>

          <div className="min-w-0">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-line-soft pb-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[12.5px] font-semibold text-ink">{pageLabel}</h2>
                <span className="rounded-full border border-line bg-surface px-2 py-0.5 text-[9.5px] font-medium tabular-nums text-ink-soft">
                  {visibleCount.toLocaleString()} {pluralize(visibleCount, "page")}
                </span>
                {view === "document" ? (
                  <Badge tone="outline" className="hidden sm:inline-flex">
                    Grouped by subdocument
                  </Badge>
                ) : null}
              </div>
              <p className="hidden text-[10px] text-ink-faint md:block">
                Click to select · Shift for a range · ⌘/Ctrl to add · right-click for actions ·
                double-click to preview
              </p>
            </div>

            {!documents.length ? (
              <div className="mb-4 flex flex-wrap items-start gap-3 rounded-xl border border-[#ecd2a6] bg-[#fdf7ea] px-4 py-3.5">
                <span className="grid size-8 shrink-0 place-items-center rounded-full border border-[#e4c795] bg-[#fbf0db] text-warn">
                  <AlertTriangle className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] font-semibold text-[#745533]">
                    No subdocuments yet — every page is currently missing
                  </p>
                  <p className="mt-0.5 text-[10.5px] leading-4 text-[#806546]">
                    Add a subdocument on the left, then select pages and assign them. You can also
                    select pages and move them straight into a new document.
                  </p>
                </div>
                <Button variant="warm" size="sm" onClick={addDocument}>
                  <Plus className="size-3.5" />
                  Add subdocument
                </Button>
              </div>
            ) : null}

            <PageGrid
              documentId={doc.id}
              documents={documents}
              analysis={analysis}
              pageCount={pageCount}
              imageVersion={imageVersion}
              pageOcr={doc.page_ocr}
              pageRotations={pageRotations}
              view={view}
              filter={effectiveFilter}
              selectedPages={selectedPages}
              activePage={jumpTarget?.page ?? null}
              cardSize={cardSize}
              scrollTargetPage={gridScrollTarget.page}
              scrollTargetToken={gridScrollTarget.token}
              anchorPage={anchorPage}
              onViewportChange={handleViewportChange}
              onSelectPage={selectPage}
              onSelectRangeToPage={selectRangeToPage}
              onAssignSelectedToDocument={assignSelection}
              onMoveSelectedToNewDocument={moveSelectionToNew}
              onExcludeSelectedPages={excludeSelection}
              onUnassignSelectedPages={unassignSelection}
              onRotateSelectedPages={rotateSelection}
              onRestorePages={restorePages}
              onPageClick={handlePageClick}
              onPreview={setPreviewPage}
              onSplit={splitAt}
              onRestore={restorePage}
              onShowAll={() => setFilter({ kind: "all" })}
            />

            {documents.length ? (
              <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-line-soft pt-3">
                <Button variant="ghost" size="sm" onClick={addDocument}>
                  <Plus className="size-3.5" />
                  Add subdocument
                </Button>
                {selectedPages.size ? (
                  <Button variant="ghost" size="sm" onClick={clearSelection}>
                    Clear {selectedPages.size} selected
                  </Button>
                ) : null}
                <span className="ml-auto flex items-center gap-1.5 text-[10px] text-ink-faint">
                  <span className="size-1.5 rounded-full bg-accent" />
                  Changes auto-save after {saveStatus === "error" ? "a retry" : "a short pause"}
                </span>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <DocumentDrawer
        open={sidebarOpen}
        onOpenChange={setSidebarOpen}
        documentId={doc.id}
        documents={documents}
        analysis={analysis}
        imageVersion={imageVersion}
        selectedDocumentId={selectedDocumentId}
        activeDocumentId={activeDocumentId}
        focusDocumentId={sidebarFocus.documentId}
        focusToken={sidebarFocus.token}
        syncDocumentId={sidebarSync.documentId}
        syncToken={sidebarSync.token}
        onListScrollSettled={handleSidebarScrollSettled}
        onSelectDocument={selectDocument}
        onAdd={addDocument}
        onRename={renameDocument}
        onMerge={mergeDocument}
        onMove={moveDocumentBy}
        onSplitFirst={splitFirst}
        onDelete={(document) => {
          setSidebarOpen(false);
          setDeleteTarget(document);
        }}
      />

      <SelectionBar
        documents={documents}
        selectedCount={selectedPages.size}
        rotating={rotatePages.isPending}
        rotationDisabled={rotatePages.isPending || selectedRotationBlocked}
        canResetRotation={canResetSelectionRotation}
        onRotate={rotateSelection}
        onAssign={assignSelection}
        onNewDocument={moveSelectionToNew}
        onExclude={excludeSelection}
        onUnassign={unassignSelection}
        onClear={clearSelection}
      />

      <PagePreviewDialog
        documentId={doc.id}
        filename={doc.filename}
        page={previewPage}
        pageCount={pageCount}
        imageVersion={imageVersion}
        documentVersion={doc.updated_at}
        rotation={previewPage ? (pageRotations?.[String(previewPage)] ?? 0) : 0}
        rotating={setPageRotation.isPending}
        ocrPending={previewPage ? doc.page_ocr.pending_pages.includes(previewPage) : false}
        ocrError={previewPage ? (doc.page_ocr.errors[String(previewPage)] ?? null) : null}
        onPageChange={setPreviewPage}
        onRotate={rotatePreviewPage}
        onRetryOcr={retryPreviewOcr}
        onClose={() => setPreviewPage(null)}
      />

      <ValidationDialog
        open={validationOpen}
        onOpenChange={setValidationOpen}
        analysis={analysis}
        documents={documents}
        onJump={jumpToPage}
      />

      {yamlDialog ? (
        <YamlDialog
          key={`${yamlDialog.mode}-${yamlDialog.nonce}`}
          open
          mode={yamlDialog.mode}
          documentId={doc.id}
          filename={doc.filename}
          onOpenChange={(open) => {
            if (!open) setYamlDialog(null);
          }}
          onBeforeImport={flush}
          onImported={(nextDocument) => {
            replaceFromServer(nextDocument);
            setFilter({ kind: "all" });
            setView("source");
            clearSelection();
          }}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Delete this subdocument?"
        description={
          deleteTarget
            ? `“${deleteTarget.title || "Untitled"}” will be removed from the split. Its ${deleteTarget.pages.length.toLocaleString()} ${pluralize(deleteTarget.pages.length, "page")} will become unassigned, not excluded.`
            : ""
        }
        confirmLabel="Delete subdocument"
        onConfirm={confirmDeleteDocument}
      />
    </div>
  );
}
