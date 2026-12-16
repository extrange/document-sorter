import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Keyboard, LoaderCircle, Plus } from "lucide-react";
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
import { DocumentSidebar } from "@/components/split/DocumentSidebar";
import { PageGrid } from "@/components/split/PageGrid";
import { PagePreviewDialog } from "@/components/split/PagePreviewDialog";
import { SelectionBar } from "@/components/split/SelectionBar";
import { ShortcutsDialog } from "@/components/split/ShortcutsDialog";
import { SplitSubheader } from "@/components/split/SplitSubheader";
import {
  LEGACY_PAGE_CARD_SIZE_STORAGE_KEY,
  PAGE_CARD_WIDTH_STEP,
  PAGE_CARD_WIDTH_STORAGE_KEY,
  clampPageCardWidth,
  parsePageCardWidth,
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
  unassignPages,
  updateDocumentTitle,
} from "@/lib/split";
import type { DocumentSort } from "@/lib/documentSearch";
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
  const [documentSort, setDocumentSort] = useState<DocumentSort>("source");
  const [filter, setFilter] = useState<SplitFilter>({ kind: "all" });
  const [selectedPages, setSelectedPages] = useState<Set<number>>(() => new Set());
  const [anchorPage, setAnchorPage] = useState<number | null>(null);
  const [previewPage, setPreviewPage] = useState<number | null>(null);
  const [validationOpen, setValidationOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [yamlDialog, setYamlDialog] = useState<YamlDialogState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Segment | null>(null);
  const [jumpTarget, setJumpTarget] = useState<JumpTarget | null>(null);
  const [cardWidth, setCardWidth] = useState<number>(() => {
    try {
      const stored =
        window.localStorage.getItem(PAGE_CARD_WIDTH_STORAGE_KEY) ??
        window.localStorage.getItem(LEGACY_PAGE_CARD_SIZE_STORAGE_KEY);
      return parsePageCardWidth(stored);
    } catch {
      return parsePageCardWidth(null);
    }
  });
  // Hover between the subdocument panel and the page grid only highlights:
  // hovering a sidebar row highlights its pages, hovering a page card
  // highlights its subdocument row. Neither side scrolls the other; the
  // panel is synced (scrolled/highlighted) only by clicking a page card.
  const [hoverSync, setHoverSync] = useState<{
    documentId: string | null;
    origin: "sidebar" | "grid" | null;
  }>({ documentId: null, origin: null });
  const [clickedDocumentSync, setClickedDocumentSync] = useState<{
    documentId: string | null;
    token: number;
  }>({ documentId: null, token: 0 });
  const [draggedPages, setDraggedPages] = useState<number[] | null>(null);
  const hoverTimerRef = useRef<number | null>(null);
  const splitterRootRef = useRef<HTMLDivElement>(null);
  const wheelZoomAccRef = useRef(0);
  const [expandedDocumentId, setExpandedDocumentId] = useState<string | null>(null);
  const [pageClickTarget, setPageClickTarget] = useState<{ page: number | null; token: number }>({
    page: null,
    token: 0,
  });
  const seenSaveError = useRef<string | null>(null);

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
  const handleCardActivate = (documentId: string) => {
    const pages =
      analysis?.pagesForDocument.get(documentId) ??
      documents.find((item) => item.id === documentId)?.pages ??
      [];
    setExpandedDocumentId(documentId);
    // Clicking a subdocument only expands it and scrolls to its first page;
    // it no longer selects the subdocument's pages.
    const firstPage = pages.length ? Math.min(...pages) : null;
    setAnchorPage(firstPage);
    if (firstPage != null) {
      setPageClickTarget({ page: firstPage, token: Date.now() });
    }
  };

  useEffect(() => {
    try {
      window.localStorage.setItem(PAGE_CARD_WIDTH_STORAGE_KEY, String(cardWidth));
    } catch {
      // Card width persistence is optional.
    }
  }, [cardWidth]);

  useEffect(() => {
    const register = workspace?.registerFlush;
    if (!register) return;
    register(flush);
    return () => register(null);
  }, [workspace, flush]);

  useEffect(
    () => () => {
      if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
    },
    [],
  );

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

  const workspaceReady = split != null;
  useEffect(() => {
    if (!workspaceReady) return;
    const element = splitterRootRef.current;
    if (!element) return;
    // Ctrl+wheel (including trackpad pinch, which browsers report the same
    // way) resizes the page cards instead of zooming the browser UI. The
    // listener must be native and non-passive to be able to preventDefault.
    // Deltas accumulate so small pinch ticks move smoothly in slider steps.
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      const delta =
        event.deltaMode === 1
          ? event.deltaY * 16
          : event.deltaMode === 2
            ? event.deltaY * window.innerHeight
            : event.deltaY;
      wheelZoomAccRef.current += -delta;
      const steps = Math.trunc(wheelZoomAccRef.current / 6);
      if (!steps) return;
      wheelZoomAccRef.current -= steps * 6;
      setCardWidth((current) => clampPageCardWidth(current + steps * PAGE_CARD_WIDTH_STEP));
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [workspaceReady]);

  const jumpToPage = useCallback((page: number) => {
    setView("source");
    setFilter({ kind: "all" });
    setJumpTarget({ page, token: Date.now() });
  }, []);

  const scheduleHoverSync = useCallback((documentId: string | null, origin: "sidebar" | "grid") => {
    if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
    if (documentId == null) {
      // Brief grace period so moving between cards in the same panel does
      // not flicker the highlight off and back on.
      hoverTimerRef.current = window.setTimeout(() => {
        setHoverSync((current) =>
          current.origin === origin ? { documentId: null, origin: null } : current,
        );
      }, 200);
      return;
    }
    hoverTimerRef.current = window.setTimeout(() => {
      setHoverSync({ documentId, origin });
    }, 150);
  }, []);

  const selectPage = (page: number) => {
    setSelectedPages(new Set([page]));
    setAnchorPage(page);
  };

  // Selecting a page syncs the subdocument panel to its owner: the sidebar
  // scrolls the row into view and keeps it highlighted. Unassigned/excluded
  // pages sync nothing.
  const syncPanelToPage = (page: number) => {
    const ownerId = analysis?.byPage.get(page)?.[0]?.id ?? null;
    if (ownerId) {
      setClickedDocumentSync({ documentId: ownerId, token: Date.now() });
    }
  };

  const togglePageSelection = (page: number) => {
    const wasSelected = selectedPages.has(page);
    setSelectedPages((current) => {
      const next = new Set(current);
      if (next.has(page)) next.delete(page);
      else next.add(page);
      return next;
    });
    // Toggling the last selected page off exits selection mode entirely.
    setAnchorPage(selectedPages.size === 1 && wasSelected ? null : page);
    syncPanelToPage(page);
  };

  const handlePageClick = (page: number, event: MouseEvent<HTMLButtonElement>) => {
    const additive = event.metaKey || event.ctrlKey;
    const range = event.shiftKey;
    if (range && anchorPage != null) {
      const from = Math.min(anchorPage, page);
      const to = Math.max(anchorPage, page);
      setSelectedPages((current) => {
        const next = new Set(current);
        for (let candidate = from; candidate <= to; candidate += 1) next.add(candidate);
        return next;
      });
      syncPanelToPage(page);
      return;
    }
    // No selection yet and no modifier: a plain click just previews the page.
    // Once anything is selected (selection mode), plain clicks toggle pages;
    // Ctrl/Cmd+click toggles into selection mode from the preview state.
    if (selectedPages.size === 0 && !additive) {
      setPreviewPage(page);
      return;
    }
    togglePageSelection(page);
  };

  const clearSelection = () => {
    setSelectedPages(new Set());
    setAnchorPage(null);
  };

  // Escape clears the selection (in addition to closing any dialog/menu).
  // Text fields keep their own Escape behavior (e.g. cancel title editing).
  useEffect(() => {
    if (!selectedPages.size) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        target.closest("input, textarea, select, [contenteditable='true']")
      )
        return;
      setSelectedPages(new Set());
      setAnchorPage(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedPages.size]);

  // "?" opens the shortcuts cheat sheet, except while typing or while
  // another dialog already owns the screen.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "?" || event.metaKey || event.ctrlKey || event.altKey) return;
      if (previewPage != null || validationOpen || yamlDialog || deleteTarget) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        target.closest("input, textarea, select, [contenteditable='true']")
      )
        return;
      event.preventDefault();
      setShortcutsOpen(true);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [previewPage, validationOpen, yamlDialog, deleteTarget]);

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

  const handleDropPages = (pages: number[], documentId: string) => {
    if (!pages.length) return;
    update((current) => assignPages(current, pages, documentId));
    clearSelection();
    setDraggedPages(null);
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

  const goToLibrary = async () => {
    const ok = workspace ? await workspace.flush() : true;
    if (!ok) {
      toast.error("Could not save split changes", {
        description: "Fix the save error in the workspace before leaving.",
      });
      return;
    }
    navigate("/");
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
      <div className="mx-auto max-w-[2560px] px-4 py-8 sm:px-6">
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
          : "Excluded pages";

  const visibleCount =
    effectiveFilter.kind === "all"
      ? pageCount
      : effectiveFilter.kind === "missing"
        ? analysis.missingPages.length
        : effectiveFilter.kind === "excluded"
          ? analysis.excludedCount
          : (documents.find((item) => item.id === effectiveFilter.documentId)?.pages.length ?? 0);

  // The SelectionBar's Preview action applies only to a single selected page.
  const singleSelectedPage = selectedPages.size === 1 ? [...selectedPages][0] : null;
  const selectionAllExcluded =
    selectedPages.size > 0 && [...selectedPages].every((page) => analysis.excludedSet.has(page));

  // While pages are selected, their subdocuments keep the membership
  // highlight on their page cards — including while hovering another
  // subdocument, whose highlight is added on top (union, not replacement).
  const selectedDocumentIds = new Set<string>();
  for (const page of selectedPages) {
    for (const owner of analysis.byPage.get(page) ?? []) selectedDocumentIds.add(owner.id);
  }
  const effectiveHighlightedDocumentIds = new Set(selectedDocumentIds);
  if (hoverSync.documentId) effectiveHighlightedDocumentIds.add(hoverSync.documentId);

  return (
    <div ref={splitterRootRef} className="min-h-[calc(100vh-14rem)]">
      <SplitSubheader
        documents={documents}
        analysis={analysis}
        pageCount={pageCount}
        saveStatus={saveStatus}
        saveError={saveError}
        onRetrySave={retrySave}
        view={view}
        onViewChange={setView}
        cardWidth={cardWidth}
        onCardWidthChange={setCardWidth}
        filter={effectiveFilter}
        onFilterChange={setFilter}
        onJump={jumpToPage}
        onOpenValidation={() => setValidationOpen(true)}
        onOpenImport={() => setYamlDialog({ mode: "import", nonce: Date.now() })}
        onOpenExport={() => void openExport()}
        onReview={() => void goReview()}
        onBackToLibrary={() => void goToLibrary()}
        selectedCount={selectedPages.size}
        onClearSelection={clearSelection}
      />

      <div
        className={cn(
          "mx-auto w-full max-w-[2560px] px-4 pt-4 sm:px-6",
          selectedPages.size ? "pb-28 xl:pb-10" : "pb-10",
        )}
      >
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[288px_minmax(0,1fr)]">
          <div className="hidden xl:block xl:self-start xl:sticky xl:top-[146px] xl:h-[calc(100vh-162px)]">
            <DocumentSidebar
              documentId={doc.id}
              documents={documents}
              analysis={analysis}
              imageVersion={imageVersion}
              selectedDocumentId={selectedDocumentId}
              sort={documentSort}
              onSortChange={setDocumentSort}
              expandedDocumentId={expandedDocumentId}
              highlightedDocumentId={hoverSync.documentId ?? clickedDocumentSync.documentId}
              syncDocumentId={clickedDocumentSync.documentId}
              syncToken={clickedDocumentSync.token}
              draggedPages={draggedPages}
              onDropPages={handleDropPages}
              onSelectDocument={selectDocument}
              onCardActivate={handleCardActivate}
              onHoverDocument={(documentId) => scheduleHoverSync(documentId, "sidebar")}
              onLeaveDocument={() => scheduleHoverSync(null, "sidebar")}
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
              <div className="flex items-center gap-2">
                <p className="hidden whitespace-nowrap text-[10px] text-ink-faint lg:block">
                  Click to preview · ⌘/Ctrl+click to select · Right-click for actions
                </p>
                <button
                  type="button"
                  onClick={() => setShortcutsOpen(true)}
                  aria-haspopup="dialog"
                  title="Splitter shortcuts (?)"
                  className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-md px-1.5 text-[10.5px] font-medium text-ink-soft transition-colors hover:bg-paper-deep hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  <Keyboard className="size-3.5" />
                  Shortcuts
                  <kbd className="hidden rounded border border-line bg-surface px-1 font-sans text-[9px] font-semibold text-ink-faint sm:inline">
                    ?
                  </kbd>
                </button>
              </div>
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
              documentSort={documentSort}
              filter={effectiveFilter}
              selectedPages={selectedPages}
              activePage={jumpTarget?.page ?? null}
              highlightedDocumentIds={effectiveHighlightedDocumentIds}
              scrollTargetPage={pageClickTarget.page}
              scrollTargetToken={pageClickTarget.token}
              cardWidth={cardWidth}
              onHoverDocument={(documentId) => scheduleHoverSync(documentId, "grid")}
              onPageDragStart={(pages) => setDraggedPages(pages)}
              onPageDragEnd={() => setDraggedPages(null)}
              onSelectPage={selectPage}
              onAssignSelectedToDocument={assignSelection}
              onMoveSelectedToNewDocument={moveSelectionToNew}
              onExcludeSelectedPages={excludeSelection}
              onUnassignSelectedPages={unassignSelection}
              onRotateSelectedPages={rotateSelection}
              onRestorePages={restorePages}
              onPageClick={handlePageClick}
              onTogglePage={togglePageSelection}
              onPreview={setPreviewPage}
              onRestore={restorePage}
              onShowAll={() => setFilter({ kind: "all" })}
            />

            {documents.length ? (
              <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-line-soft pt-3">
                <Button variant="ghost" size="sm" onClick={addDocument}>
                  <Plus className="size-3.5" />
                  Add subdocument
                </Button>
                <span className="ml-auto flex items-center gap-1.5 text-[10px] text-ink-faint">
                  <span className="size-1.5 rounded-full bg-accent" />
                  Changes auto-save after {saveStatus === "error" ? "a retry" : "a short pause"}
                </span>
              </div>
            ) : null}
          </div>
        </div>
      </div>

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
        singleSelectedPage={singleSelectedPage}
        onPreview={setPreviewPage}
        selectionAllExcluded={selectionAllExcluded}
        onRestore={() => restorePages([...selectedPages])}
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

      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />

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
