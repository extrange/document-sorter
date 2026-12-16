import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import {
  Ban,
  Check,
  ChevronDown,
  CircleDashed,
  Copy,
  Expand,
  LoaderCircle,
  Plus,
  RotateCcw,
  RotateCw,
  TriangleAlert,
  Undo2,
} from "lucide-react";
import type { PageOcrInfo, PageRotationMode, Segment } from "@/api/types";
import { filterAndSortDocuments, type DocumentSort } from "@/lib/documentSearch";
import {
  PAGE_CARD_DEFAULT_WIDTH,
  clampPageCardWidth,
  type SplitFilter,
  type SplitView,
} from "@/components/split/types";
import { Thumbnail } from "@/components/ui/Thumbnail";
import { Tooltip } from "@/components/ui/Tooltip";
import { DANGER_COLOR, EXCLUDED_COLOR, SELECTION_COLOR, segmentColor } from "@/lib/colors";
import { hasRealPointerMovement, type PointerPosition } from "@/lib/pointerHover";
import type { SplitAnalysis } from "@/lib/split";
import { cn, formatCompactRanges } from "@/lib/utils";

interface PageGridProps {
  documentId: string;
  documents: Segment[];
  analysis: SplitAnalysis;
  pageCount: number;
  imageVersion: string;
  pageOcr: PageOcrInfo;
  pageRotations?: Record<string, number>;
  view: SplitView;
  documentSort?: DocumentSort;
  filter: SplitFilter;
  selectedPages: Set<number>;
  activePage: number | null;
  highlightedDocumentIds?: ReadonlySet<string>;
  scrollTargetPage?: number | null;
  scrollTargetToken?: number;
  cardWidth?: number;
  onHoverDocument?: (documentId: string | null) => void;
  onPageDragStart?: (pages: number[]) => void;
  onPageDragEnd?: () => void;
  onTogglePage: (page: number) => void;
  onSelectPage?: (page: number) => void;
  onAssignSelectedToDocument?: (documentId: string) => void;
  onMoveSelectedToNewDocument?: () => void;
  onExcludeSelectedPages?: () => void;
  onUnassignSelectedPages?: () => void;
  onRotateSelectedPages?: (mode: PageRotationMode) => void;
  onRestorePages?: (pages: number[]) => void;
  onPageClick: (page: number, event: MouseEvent<HTMLButtonElement>) => void;
  onPreview: (page: number) => void;
  onRestore: (page: number) => void;
  onShowAll: () => void;
}

const EMPTY_HIGHLIGHT_SET: ReadonlySet<number> = new Set();
const EMPTY_DOCUMENT_ID_SET: ReadonlySet<string> = new Set();
const GRID_GAP = 10;
const SECTION_GAP = 24;
const SECTION_HEADER_HEIGHT = 36;
const SECTION_EMPTY_HEIGHT = 72;
const VIRTUAL_OVERSCAN_ROWS = 3;
const VIRTUAL_OVERSCAN_PX = 800;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Footer row height grows gently with card width (16px at the old "small", ~20px at "large"). */
function footerHeightForWidth(cardWidth: number): number {
  return clamp(14 + cardWidth * 0.02, 15, 22);
}

interface GridMetrics {
  columns: number;
  cardWidth: number;
  cardHeight: number;
  rowPitch: number;
}

interface GridSection {
  key: string;
  title: string;
  pages: number[];
  index?: number;
  emptyCopy?: string;
  excluded?: boolean;
  owner?: Segment;
  warning?: boolean;
}

interface PageContextMenuState {
  page: number;
  x: number;
  y: number;
  pages: number[];
  ownerLabel: string;
}

function getGridMetrics(containerWidth: number, requestedWidth: number): GridMetrics {
  const targetWidth = clampPageCardWidth(requestedWidth);
  const width = containerWidth > 0 ? containerWidth : targetWidth;
  // Exact width (not stretched to fill the row) so the size slider tracks
  // continuously; a narrower container than the target shrinks to one column.
  const cardWidth = Math.min(targetWidth, width);
  const columns = Math.max(1, Math.floor((width + GRID_GAP) / (cardWidth + GRID_GAP)));
  const thumbnailHeight = Math.max(0, cardWidth - 14) * (11 / 8.5);
  const cardHeight = thumbnailHeight + 6 + footerHeightForWidth(cardWidth) + 12 + 2;
  return { columns, cardWidth, cardHeight, rowPitch: cardHeight + GRID_GAP };
}

interface ViewportState {
  width: number;
  top: number;
  bottom: number;
}

function useElementViewport(ref: RefObject<HTMLDivElement | null>): ViewportState {
  const [viewport, setViewport] = useState<ViewportState>({ width: 0, top: 0, bottom: 0 });

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    let frame = 0;
    let scheduled = false;
    const update = () => {
      scheduled = false;
      const rect = element.getBoundingClientRect();
      const contentTop = rect.top + window.scrollY;
      const next: ViewportState = {
        width: rect.width,
        top: window.scrollY - contentTop,
        bottom: window.scrollY - contentTop + window.innerHeight,
      };
      setViewport((current) =>
        Math.abs(current.width - next.width) < 0.5 &&
        Math.abs(current.top - next.top) < 1 &&
        Math.abs(current.bottom - next.bottom) < 1
          ? current
          : next,
      );
    };
    const schedule = () => {
      if (scheduled) return;
      scheduled = true;
      frame = window.requestAnimationFrame(update);
    };
    update();
    const observer = new ResizeObserver(schedule);
    observer.observe(element);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [ref]);

  return viewport;
}

export function PageGrid({
  documentId,
  documents,
  analysis,
  pageCount,
  imageVersion,
  pageOcr,
  pageRotations,
  view,
  documentSort = "source",
  filter,
  selectedPages,
  activePage,
  highlightedDocumentIds = EMPTY_DOCUMENT_ID_SET,
  scrollTargetPage = null,
  scrollTargetToken = 0,
  cardWidth = PAGE_CARD_DEFAULT_WIDTH,
  onHoverDocument,
  onPageDragStart,
  onPageDragEnd,
  onTogglePage,
  onSelectPage,
  onAssignSelectedToDocument,
  onMoveSelectedToNewDocument,
  onExcludeSelectedPages,
  onUnassignSelectedPages,
  onRotateSelectedPages,
  onRestorePages,
  onPageClick,
  onPreview,
  onRestore,
  onShowAll,
}: PageGridProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const handledJumpRef = useRef<number | null>(null);
  const handledScrollTokenRef = useRef(0);
  const lastHoverPosRef = useRef<PointerPosition | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressStartRef = useRef<{ page: number; x: number; y: number } | null>(null);
  const suppressedClickPageRef = useRef<number | null>(null);
  const [contextMenu, setContextMenu] = useState<PageContextMenuState | null>(null);
  const [contextAssignOpen, setContextAssignOpen] = useState(false);
  const [contextAssignQuery, setContextAssignQuery] = useState("");
  const viewport = useElementViewport(containerRef);
  const metrics = useMemo(
    () => getGridMetrics(viewport.width, cardWidth),
    [viewport.width, cardWidth],
  );
  // Card chrome scales with the chosen width: page-number badge and footer
  // text grow gently, and the hover actions step up once cards are wide.
  const badgeFontSize = clamp(9 + metrics.cardWidth * 0.007, 9.5, 12);
  const footerFontSize = clamp(9 + metrics.cardWidth * 0.009, 9.5, 12.5);
  const actionClass = metrics.cardWidth >= 220 ? "size-7" : "size-6";
  const actionIconClass = metrics.cardWidth >= 220 ? "size-3.5" : "size-3";
  const indexById = useMemo(
    () => new Map(documents.map((document, index) => [document.id, index])),
    [documents],
  );
  const sourcePages = useMemo(
    () => (view === "source" ? resolveSourcePages(filter, documents, analysis, pageCount) : []),
    [view, filter, documents, analysis, pageCount],
  );
  const selectionMode = selectedPages.size > 0;
  const highlightedPages = useMemo<ReadonlySet<number>>(() => {
    if (!highlightedDocumentIds.size) return EMPTY_HIGHLIGHT_SET;
    const pages = new Set<number>();
    for (const documentId of highlightedDocumentIds) {
      for (const page of analysis.pagesForDocument.get(documentId) ?? []) pages.add(page);
    }
    return pages;
  }, [highlightedDocumentIds, analysis]);
  // Serve a thumbnail bucket matched to the rendered card size (and display
  // density) so large cards stay crisp without paying for big images at
  // small card sizes.
  const thumbWidth = useMemo(() => {
    const needed = metrics.cardWidth * (window.devicePixelRatio || 1);
    return needed <= 256 ? 256 : needed <= 512 ? 512 : needed <= 1024 ? 1024 : 2048;
  }, [metrics.cardWidth]);
  const handleCardHover = (event: MouseEvent<HTMLDivElement>, ownerId: string | null) => {
    const last = lastHoverPosRef.current;
    lastHoverPosRef.current = { x: event.clientX, y: event.clientY };
    if (
      !hasRealPointerMovement(event.clientX, event.clientY, event.movementX, event.movementY, last)
    ) {
      return;
    }
    onHoverDocument?.(ownerId);
  };
  const handleCardDragStart = (event: DragEvent<HTMLDivElement>, page: number) => {
    // Dragging an unselected card adds it to the selection (entering
    // selection mode if needed) and drags the whole selection; dragging a
    // selected card drags the selection as-is.
    clearLongPressTimer();
    const pages = selectedPages.has(page)
      ? [...selectedPages].sort((a, b) => a - b)
      : [...selectedPages, page].sort((a, b) => a - b);
    if (!selectedPages.has(page)) onTogglePage(page);
    event.dataTransfer.setData("application/x-document-sorter-pages", JSON.stringify(pages));
    event.dataTransfer.setData(
      "text/plain",
      pages.length === 1 ? `Page ${page}` : `${pages.length} pages`,
    );
    event.dataTransfer.effectAllowed = "move";
    // Compact count-chip drag ghost (a full card snapshot is huge at large
    // card sizes); removed next frame once the browser has captured it.
    const ghost = document.createElement("div");
    ghost.textContent = pages.length === 1 ? `Page ${page}` : `${pages.length} pages`;
    ghost.style.cssText =
      "position:fixed;top:-100px;left:-100px;padding:6px 12px;border-radius:999px;background:#202b26;color:#f7f4ea;font:600 13px system-ui,sans-serif;border:1px solid #526059;box-shadow:0 10px 24px -8px rgb(0 0 0 / 0.45);white-space:nowrap";
    document.body.appendChild(ghost);
    event.dataTransfer.setDragImage(ghost, 24, 16);
    requestAnimationFrame(() => ghost.remove());
    onPageDragStart?.(pages);
  };
  const clearLongPressTimer = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressStartRef.current = null;
  };
  // Touch/pen long-press toggles selection (the touch equivalent of the
  // hover check circle). Mouse is excluded: right-click and drag own it.
  // Moving >10px or releasing early cancels, so normal scrolling is intact;
  // the click synthesized after a fired long-press is suppressed by page.
  const handleCardPointerDown = (event: ReactPointerEvent<HTMLDivElement>, page: number) => {
    if (event.pointerType === "mouse") return;
    if ((event.target as HTMLElement).closest("[data-hover-action]")) return;
    clearLongPressTimer();
    longPressStartRef.current = { page, x: event.clientX, y: event.clientY };
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      longPressStartRef.current = null;
      suppressedClickPageRef.current = page;
      onTogglePage(page);
    }, 500);
  };
  const handleCardPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = longPressStartRef.current;
    if (!start) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) {
      clearLongPressTimer();
    }
  };
  const consumeSuppressedClick = (page: number): boolean => {
    if (suppressedClickPageRef.current !== page) return false;
    suppressedClickPageRef.current = null;
    return true;
  };
  useEffect(
    () => () => {
      if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    },
    [],
  );
  const sections = useMemo<GridSection[]>(() => {
    const next: GridSection[] = [];
    if (filter.kind === "missing" || filter.kind === "duplicates" || filter.kind === "excluded") {
      const pages =
        filter.kind === "missing"
          ? analysis.missingPages
          : filter.kind === "duplicates"
            ? analysis.duplicatePages
            : [...analysis.excludedSet].sort((a, b) => a - b);
      next.push({
        key: filter.kind,
        title:
          filter.kind === "missing"
            ? "Missing pages"
            : filter.kind === "duplicates"
              ? "Duplicate pages"
              : "Excluded pages",
        pages,
        emptyCopy:
          filter.kind === "missing"
            ? "Every page is assigned or excluded."
            : filter.kind === "duplicates"
              ? "No page belongs to more than one document."
              : "No pages are excluded.",
        excluded: filter.kind === "excluded",
        warning: filter.kind !== "excluded",
      });
      return next;
    }

    // Grouped sections follow the subdocument panel's selected sort.
    const sortedDocuments = filterAndSortDocuments(documents, "", documentSort).map(
      ({ document }) => document,
    );
    const visibleDocuments =
      filter.kind === "document"
        ? sortedDocuments.filter((document) => document.id === filter.documentId)
        : sortedDocuments;
    for (const document of visibleDocuments) {
      const index = indexById.get(document.id) ?? 0;
      next.push({
        key: document.id,
        title: document.title || `Document ${index + 1}`,
        pages: analysis.pagesForDocument.get(document.id) ?? [],
        index,
        owner: document,
        emptyCopy:
          "No pages assigned yet. Switch to source order, select pages, then assign them to this subdocument.",
      });
    }
    if (filter.kind === "all" && analysis.missingPages.length) {
      next.push({
        key: "missing",
        title: "Missing pages",
        pages: analysis.missingPages,
        warning: true,
        emptyCopy: "Every page is assigned or excluded.",
      });
    }
    if (filter.kind === "all" && analysis.conflictingPages.length) {
      next.push({
        key: "conflicts",
        title: "Conflicting pages",
        pages: analysis.conflictingPages,
        warning: true,
        emptyCopy: "No page is both assigned and excluded.",
      });
    }
    if (filter.kind === "all") {
      next.push({
        key: "excluded",
        title: "Excluded pages",
        pages: [...analysis.excludedSet].sort((a, b) => a - b),
        excluded: true,
        emptyCopy:
          "No pages are excluded. Excluded pages are deliberately omitted from the exported ZIP.",
      });
    }
    return next;
  }, [filter, documents, documentSort, indexById, analysis]);
  const sectionMetrics = useMemo(() => {
    let offset = 0;
    return sections.map((section) => {
      const rows = Math.ceil(section.pages.length / metrics.columns);
      const height =
        SECTION_HEADER_HEIGHT +
        (section.pages.length ? rows * metrics.rowPitch - GRID_GAP : SECTION_EMPTY_HEIGHT);
      const metric = { section, offset, height };
      offset += height + SECTION_GAP;
      return metric;
    });
  }, [sections, metrics]);
  const totalSectionHeight = sectionMetrics.length
    ? sectionMetrics[sectionMetrics.length - 1].offset +
      sectionMetrics[sectionMetrics.length - 1].height
    : 0;

  useEffect(() => {
    if (activePage == null) {
      handledJumpRef.current = null;
      return;
    }
    if (view !== "source" || viewport.width <= 0 || !sourcePages.length) return;
    if (handledJumpRef.current === activePage) return;
    const pageIndex = sourcePages.indexOf(activePage);
    if (pageIndex < 0) return;
    const container = containerRef.current;
    if (!container) return;
    handledJumpRef.current = activePage;
    const row = Math.floor(pageIndex / metrics.columns);
    const contentTop = container.getBoundingClientRect().top + window.scrollY;
    const targetY =
      contentTop + row * metrics.rowPitch + metrics.cardHeight / 2 - window.innerHeight / 2;
    window.scrollTo({ top: Math.max(0, targetY), behavior: "smooth" });
  }, [activePage, view, viewport.width, sourcePages, metrics]);

  useEffect(() => {
    if (!scrollTargetToken || handledScrollTokenRef.current === scrollTargetToken) return;
    if (scrollTargetPage == null || viewport.width <= 0) return;
    const container = containerRef.current;
    if (!container) return;
    const contentTop = container.getBoundingClientRect().top + window.scrollY;
    const centerOffset = window.innerHeight / 2;
    let pageTop: number | null = null;
    if (view === "source") {
      const pageIndex = sourcePages.indexOf(scrollTargetPage);
      if (pageIndex >= 0) {
        const row = Math.floor(pageIndex / metrics.columns);
        pageTop = row * metrics.rowPitch;
      }
    } else {
      const metric = sectionMetrics.find((item) => item.section.pages.includes(scrollTargetPage));
      if (metric) {
        const pageIndex = metric.section.pages.indexOf(scrollTargetPage);
        const row = Math.floor(pageIndex / metrics.columns);
        pageTop = metric.offset + SECTION_HEADER_HEIGHT + row * metrics.rowPitch;
      }
    }
    if (pageTop == null) return;
    handledScrollTokenRef.current = scrollTargetToken;
    // Already fully in view: selecting/scrolling to it should not move the page.
    if (pageTop >= viewport.top && pageTop + metrics.cardHeight <= viewport.bottom) return;
    const targetY = contentTop + pageTop + metrics.cardHeight / 2 - centerOffset;
    window.scrollTo({ top: Math.max(0, targetY), behavior: "smooth" });
  }, [
    scrollTargetToken,
    scrollTargetPage,
    view,
    viewport.width,
    viewport.top,
    viewport.bottom,
    sourcePages,
    sectionMetrics,
    metrics,
  ]);

  const openContextMenu = (
    event: MouseEvent<HTMLDivElement>,
    page: number,
    explicitOwner?: Segment,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    if (!selectedPages.has(page)) onSelectPage?.(page);
    const owners = analysis.byPage.get(page) ?? [];
    const ownerLabel =
      explicitOwner?.title ||
      (owners.length
        ? owners
            .map((owner) => owner.title || `Document ${(indexById.get(owner.id) ?? -1) + 1}`)
            .join(" + ")
        : "Unassigned");
    const pages = selectedPages.has(page) ? [...selectedPages].sort((a, b) => a - b) : [page];
    setContextAssignOpen(false);
    setContextAssignQuery("");
    const menuWidth = 264;
    const menuHeight = 430;
    setContextMenu({
      page,
      x: Math.max(8, Math.min(event.clientX, window.innerWidth - menuWidth - 8)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - menuHeight - 8)),
      pages,
      ownerLabel: analysis.excludedSet.has(page) ? "Excluded" : ownerLabel,
    });
  };

  useEffect(() => {
    if (!contextMenu) return;
    contextMenuRef.current?.focus();
    const close = () => setContextMenu(null);
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (target?.closest("[data-document-picker-content]")) return;
      if (contextMenuRef.current && !contextMenuRef.current.contains(event.target as Node)) close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    const onScroll = (event: Event) => {
      const target = event.target as Element | null;
      if (target?.closest?.("[data-document-picker-content]")) return;
      if (contextMenuRef.current?.contains(event.target as Node)) return;
      close();
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
    };
  }, [contextMenu]);

  const closeContextMenu = () => {
    setContextMenu(null);
    setContextAssignOpen(false);
    setContextAssignQuery("");
  };

  const runContextAction = (action?: () => void) => {
    closeContextMenu();
    action?.();
  };

  const contextMenuPortal = contextMenu
    ? createPortal(
        <div
          ref={contextMenuRef}
          tabIndex={-1}
          role="menu"
          aria-label={`Actions for page ${contextMenu.page}`}
          className="fixed z-[95] max-h-[calc(100vh-16px)] w-64 overflow-y-auto overscroll-contain rounded-xl border border-line bg-surface p-1.5 text-ink shadow-lift focus:outline-none"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onContextMenu={(event) => event.preventDefault()}
        >
          <div className="border-b border-line-soft px-2 pb-2 pt-1.5">
            <p className="text-[11px] font-semibold text-ink">Page {contextMenu.page}</p>
            <p
              className="mt-0.5 truncate text-[10px] text-ink-faint"
              title={contextMenu.ownerLabel}
            >
              {contextMenu.ownerLabel}
              {contextMenu.pages.length > 1 ? ` · ${contextMenu.pages.length} pages selected` : ""}
            </p>
          </div>
          <div className="py-1">
            <ContextMenuItem
              icon={<Expand className="size-3.5" />}
              label="Preview page"
              onClick={() => runContextAction(() => onPreview(contextMenu.page))}
            />
          </div>
          <div className="border-t border-line-soft py-1">
            <button
              type="button"
              role="menuitem"
              aria-expanded={contextAssignOpen}
              disabled={!documents.length || !onAssignSelectedToDocument}
              onClick={() => {
                const opening = !contextAssignOpen;
                setContextAssignOpen(opening);
                if (opening) {
                  setContextMenu((current) =>
                    current && current.y + 620 > window.innerHeight - 8
                      ? { ...current, y: Math.max(8, window.innerHeight - 628) }
                      : current,
                  );
                }
              }}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[11.5px] text-ink-soft outline-none transition-colors hover:bg-paper-deep hover:text-ink disabled:pointer-events-none disabled:opacity-40"
            >
              <Copy className="size-3.5 shrink-0" />
              <span className="flex-1">Assign to…</span>
              <ChevronDown
                className={cn(
                  "size-3.5 shrink-0 text-ink-faint transition-transform",
                  contextAssignOpen && "rotate-180",
                )}
              />
            </button>
            {contextAssignOpen ? (
              <div className="mb-1 rounded-md border border-line bg-surface-muted p-1">
                <input
                  autoFocus
                  value={contextAssignQuery}
                  onChange={(event) => setContextAssignQuery(event.target.value)}
                  placeholder="Search subdocuments"
                  aria-label="Search subdocuments to assign"
                  className="h-7 w-full rounded border border-line bg-surface px-2 text-[11px] text-ink placeholder:text-ink-faint focus:outline-none focus:ring-2 focus:ring-accent/25"
                />
                <div className="mt-1 max-h-44 overflow-y-auto overscroll-contain">
                  {filterAndSortDocuments(documents, contextAssignQuery, "source").map(
                    ({ document, index }) => {
                      const color = segmentColor(index);
                      return (
                        <button
                          key={document.id}
                          type="button"
                          onClick={() =>
                            runContextAction(() => onAssignSelectedToDocument?.(document.id))
                          }
                          className="flex w-full items-center gap-2 rounded-md px-1.5 py-1.5 text-left text-[11px] text-ink-soft outline-none transition-colors hover:bg-paper-deep hover:text-ink"
                        >
                          <span
                            className="grid size-5 shrink-0 place-items-center rounded text-[8.5px] font-bold text-white"
                            style={{ backgroundColor: color.solid }}
                          >
                            {index + 1}
                          </span>
                          <span className="min-w-0 flex-1 truncate">
                            {document.title || `Document ${index + 1}`}
                          </span>
                          <span className="shrink-0 text-[9px] tabular-nums text-ink-faint">
                            {document.pages.length}
                          </span>
                        </button>
                      );
                    },
                  )}
                  {!filterAndSortDocuments(documents, contextAssignQuery, "source").length ? (
                    <p className="px-2 py-3 text-center text-[10.5px] text-ink-faint">
                      No matching subdocuments.
                    </p>
                  ) : null}
                </div>
              </div>
            ) : null}
            <ContextMenuItem
              icon={<Plus className="size-3.5" />}
              label="Move to new document"
              disabled={!onMoveSelectedToNewDocument}
              onClick={() => runContextAction(onMoveSelectedToNewDocument)}
            />
            {contextMenu.pages.every((page) => analysis.excludedSet.has(page)) ? (
              <ContextMenuItem
                icon={<Undo2 className="size-3.5" />}
                label={
                  contextMenu.pages.length === 1
                    ? "Restore page"
                    : `Restore ${contextMenu.pages.length} pages`
                }
                disabled={!onRestorePages && !onRestore}
                onClick={() =>
                  runContextAction(() =>
                    onRestorePages
                      ? onRestorePages(contextMenu.pages)
                      : onRestore(contextMenu.page),
                  )
                }
              />
            ) : (
              <ContextMenuItem
                icon={<Ban className="size-3.5" />}
                label={contextMenu.pages.length === 1 ? "Exclude page" : "Exclude pages"}
                disabled={!onExcludeSelectedPages}
                danger
                onClick={() => runContextAction(onExcludeSelectedPages)}
              />
            )}
            <ContextMenuItem
              icon={<CircleDashed className="size-3.5" />}
              label="Unassign pages"
              disabled={
                !onUnassignSelectedPages ||
                contextMenu.pages.every((page) => !analysis.byPage.get(page)?.length)
              }
              onClick={() => runContextAction(onUnassignSelectedPages)}
            />
          </div>
          <div className="border-t border-line-soft py-1">
            <ContextMenuItem
              icon={<RotateCcw className="size-3.5" />}
              label="Rotate left 90°"
              disabled={
                !onRotateSelectedPages ||
                contextMenu.pages.some((page) => pageOcr.pending_pages.includes(page))
              }
              onClick={() => runContextAction(() => onRotateSelectedPages?.("left"))}
            />
            <ContextMenuItem
              icon={<RotateCw className="size-3.5" />}
              label="Rotate right 90°"
              disabled={
                !onRotateSelectedPages ||
                contextMenu.pages.some((page) => pageOcr.pending_pages.includes(page))
              }
              onClick={() => runContextAction(() => onRotateSelectedPages?.("right"))}
            />
            <ContextMenuItem
              icon={<Undo2 className="size-3.5" />}
              label="Reset rotation"
              disabled={
                !onRotateSelectedPages ||
                contextMenu.pages.some((page) => pageOcr.pending_pages.includes(page)) ||
                contextMenu.pages.every((page) => !pageRotations?.[String(page)])
              }
              onClick={() => runContextAction(() => onRotateSelectedPages?.("reset"))}
            />
          </div>
        </div>,
        document.body,
      )
    : null;

  const renderCard = (
    page: number,
    explicitOwner?: Segment,
    keySuffix = "",
    positionStyle?: CSSProperties,
  ) => {
    const owners = analysis.byPage.get(page) ?? [];
    const owner = explicitOwner ?? owners[0];
    const ownerIndex = owner ? (indexById.get(owner.id) ?? 0) : -1;
    const color = ownerIndex >= 0 ? segmentColor(ownerIndex) : null;
    const excluded = analysis.excludedSet.has(page);
    const missing = analysis.missingSet.has(page);
    const duplicate = analysis.duplicateSet.has(page);
    const conflict = analysis.conflictSet.has(page);
    const selected = selectedPages.has(page);
    const isActive = activePage === page;
    const highlighted =
      highlightedPages.has(page) &&
      (!explicitOwner || highlightedDocumentIds.has(explicitOwner.id));
    const hoverOwnerId = explicitOwner?.id ?? owners[0]?.id ?? null;
    const pageOcrPending = pageOcr.pending_pages.includes(page);
    const pageOcrError = pageOcr.errors[String(page)];

    const footerOwner = explicitOwner ?? owners[0];
    const footerTitle = footerOwner?.title?.trim()
      ? `${ownerIndex + 1}. ${footerOwner.title}`
      : conflict
        ? "Conflict"
        : duplicate
          ? `${owners.length} documents`
          : excluded
            ? "Excluded"
            : "Unassigned";

    const ownersTitle = owners.length
      ? owners.map((item) => item.title || "Untitled").join(" + ")
      : excluded
        ? "Excluded from output"
        : "Not assigned to any document";

    // Membership (highlighted) is carried outside the card: segment border
    // + soft tint + outer glow. Selection is carried by geometry instead of
    // a ring: the preview shrinks by a 6px margin into a subtle accent mat
    // (card background) with a check badge, so the two states never compete
    // as outlines. Duplicate/conflict pages keep the danger border.
    const membershipSolid = highlighted ? (color?.solid ?? "#d97706") : null;
    const selectionMatFill = `color-mix(in srgb, ${SELECTION_COLOR} 16%, var(--color-surface))`;
    const borderColor = selected
      ? highlighted && !conflict && !duplicate
        ? (color?.solid ?? SELECTION_COLOR)
        : SELECTION_COLOR
      : conflict || duplicate
        ? DANGER_COLOR
        : highlighted
          ? (color?.solid ?? "#d97706")
          : missing
            ? "#ded8ca"
            : excluded
              ? EXCLUDED_COLOR
              : (color?.border ?? "#ded8ca");
    const highlightShadow = membershipSolid
      ? `0 0 0 1px ${membershipSolid}59, 0 10px 22px -8px ${membershipSolid}80`
      : undefined;

    const id = view === "source" ? `page-${page}` : `page-${explicitOwner?.id ?? "all"}-${page}`;

    return (
      <div
        key={`${page}${keySuffix}`}
        id={id}
        title={`Page ${page} · ${ownersTitle}`}
        className={cn(
          "group relative h-full scroll-mt-56 rounded-lg border bg-surface p-1.5 shadow-[0_1px_1px_rgb(60_50_30/0.05),0_3px_7px_-4px_rgb(60_50_30/0.18)] transition-[box-shadow,transform,border-color,background-color] duration-150 hover:-translate-y-px hover:shadow-[0_2px_3px_rgb(60_50_30/0.06),0_10px_18px_-10px_rgb(60_50_30/0.3)]",
          positionStyle && "absolute",
          isActive && !selected && "ring-2 ring-[#b45309] ring-offset-2 ring-offset-paper",
          duplicate && !selected && "bg-[#fffaf8]",
        )}
        style={{
          borderColor,
          ...(membershipSolid
            ? {
                backgroundColor: selected ? selectionMatFill : (color?.soft ?? "#fdf6e3"),
                boxShadow: highlightShadow,
              }
            : selected
              ? { backgroundColor: selectionMatFill }
              : null),
          ...positionStyle,
        }}
        draggable
        onDragStart={(event) => handleCardDragStart(event, page)}
        onDragEnd={() => onPageDragEnd?.()}
        onPointerDown={(event) => handleCardPointerDown(event, page)}
        onPointerMove={handleCardPointerMove}
        onPointerUp={clearLongPressTimer}
        onPointerCancel={clearLongPressTimer}
        onMouseEnter={(event) => handleCardHover(event, hoverOwnerId)}
        onMouseLeave={() => onHoverDocument?.(null)}
        onContextMenu={(event) => openContextMenu(event, page, explicitOwner)}
      >
        <button
          type="button"
          aria-label={`Preview page ${page}, ${ownersTitle}${excluded ? ", excluded" : ""}${duplicate ? ", in multiple documents" : ""}`}
          onClick={(event) => {
            if (consumeSuppressedClick(page)) return;
            onPageClick(page, event);
          }}
          className="flex h-full w-full flex-col rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <div
            className="relative aspect-[8.5/11] shrink-0 overflow-hidden rounded-[4px] border border-[#e6e0d4] bg-[#f3efe5] transition-[margin] duration-150"
            style={{ margin: selected ? 6 : 0 }}
          >
            <Thumbnail
              documentId={documentId}
              page={page}
              version={imageVersion}
              width={thumbWidth}
              alt={`Page ${page} preview`}
              className="absolute inset-0 h-full w-full"
              imageClassName="object-cover object-top"
            />

            {excluded ? (
              <div className="pointer-events-none absolute inset-0 hatch-strong bg-[#f2ede2]/55" />
            ) : null}
            {missing ? (
              <div className="pointer-events-none absolute inset-0 bg-[#e8e2d5]/20" />
            ) : null}

            {selectionMode ? null : (
              <span
                className="absolute left-1.5 top-1.5 inline-flex min-w-6 items-center justify-center rounded-[3px] border border-[#2d3631]/20 bg-[#25302b]/88 px-1.5 py-0.5 font-semibold tabular-nums text-[#faf7ee] shadow-sm backdrop-blur-[1px]"
                style={{ fontSize: badgeFontSize }}
              >
                {page}
              </span>
            )}

            <div className="pointer-events-none absolute bottom-1.5 left-1.5 right-1.5 flex flex-wrap items-end gap-1">
              {conflict ? (
                <StatusChip tone="danger" icon={<TriangleAlert className="size-2.5" />}>
                  Conflict
                </StatusChip>
              ) : null}
              {duplicate ? (
                <StatusChip tone="danger" icon={<Copy className="size-2.5" />}>
                  In {owners.length} docs
                </StatusChip>
              ) : null}
              {excluded ? (
                <StatusChip tone="muted" icon={<Ban className="size-2.5" />}>
                  Excluded
                </StatusChip>
              ) : null}
              {missing ? (
                <StatusChip tone="neutral" icon={<CircleDashed className="size-2.5" />}>
                  Missing
                </StatusChip>
              ) : null}
            </div>

            {pageOcrPending ? (
              <span className="pointer-events-none absolute bottom-2 right-1.5 inline-flex items-center gap-1 rounded-[3px] border border-[#b7d2df] bg-[#f1f7fa]/95 px-1.5 py-0.5 text-[8px] font-semibold text-info shadow-sm backdrop-blur-[1px]">
                <LoaderCircle className="size-2.5 animate-spin" />
                OCR
              </span>
            ) : pageOcrError ? (
              <span
                title={pageOcrError}
                className="pointer-events-none absolute bottom-2 right-1.5 inline-flex items-center gap-1 rounded-[3px] border border-[#efb8b2] bg-[#fdf4f2]/95 px-1.5 py-0.5 text-[8px] font-semibold text-danger shadow-sm backdrop-blur-[1px]"
              >
                <TriangleAlert className="size-2.5" />
                OCR
              </span>
            ) : null}

            <span
              className="absolute inset-x-0 bottom-0 h-[3px]"
              style={{
                backgroundColor:
                  conflict || duplicate
                    ? DANGER_COLOR
                    : color?.solid || (excluded ? EXCLUDED_COLOR : "#ded8ca"),
              }}
              aria-hidden="true"
            />
          </div>

          <div className="mt-1.5 flex items-center gap-1.5 px-0.5">
            <span
              className="size-1.5 shrink-0 rounded-full"
              style={{ backgroundColor: color?.solid || (excluded ? EXCLUDED_COLOR : "#cfc7b7") }}
              aria-hidden="true"
            />
            <span
              className={cn(
                "min-w-0 flex-1 truncate font-medium leading-4",
                missing || excluded ? "text-ink-faint" : "text-ink-soft",
              )}
              style={{ fontSize: footerFontSize }}
            >
              {footerTitle}
            </span>
            {explicitOwner && owners.length > 1 ? (
              <span className="shrink-0 rounded bg-danger-soft px-1 text-[8px] font-semibold text-danger">
                dup
              </span>
            ) : null}
          </div>
        </button>

        {selectionMode ? (
          <div
            className="absolute z-20 transition-all duration-150"
            style={{ top: selected ? 18 : 12, left: selected ? 18 : 12 }}
          >
            <Tooltip content="Preview page">
              <button
                type="button"
                data-hover-action
                onClick={(event) => {
                  event.stopPropagation();
                  if (consumeSuppressedClick(page)) return;
                  onPreview(page);
                }}
                onDragStart={(event) => event.stopPropagation()}
                aria-label={`Preview page ${page}`}
                className={cn(
                  "grid place-items-center rounded-[4px] border border-[#d4ccbc] bg-surface/95 text-ink-soft opacity-0 shadow-sm backdrop-blur-[2px] transition-all duration-150 hover:bg-surface hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:opacity-100 focus-visible:outline-accent group-hover:opacity-100",
                  actionClass,
                )}
              >
                <Expand className={actionIconClass} />
              </button>
            </Tooltip>
          </div>
        ) : null}

        <div
          className="absolute z-20 flex gap-1 transition-all duration-150"
          style={{ top: selected ? 18 : 12, right: selected ? 18 : 12 }}
        >
          {excluded ? (
            <Tooltip content="Restore page">
              <button
                type="button"
                data-hover-action
                onClick={(event) => {
                  event.stopPropagation();
                  onRestore(page);
                }}
                onDragStart={(event) => event.stopPropagation()}
                aria-label={`Restore page ${page}`}
                className={cn(
                  "grid place-items-center rounded border border-[#d4ccbc] bg-surface/95 text-ink-soft opacity-0 shadow-sm backdrop-blur-[2px] transition-all duration-150 hover:bg-surface hover:text-accent group-hover:opacity-100 group-focus-within:opacity-100",
                  actionClass,
                )}
              >
                <Undo2 className={actionIconClass} />
              </button>
            </Tooltip>
          ) : null}
          <Tooltip content={selected ? "Deselect page" : "Select page"}>
            <button
              type="button"
              data-hover-action
              aria-pressed={selected}
              aria-label={selected ? `Deselect page ${page}` : `Select page ${page}`}
              onClick={(event) => {
                event.stopPropagation();
                if (consumeSuppressedClick(page)) return;
                onTogglePage(page);
              }}
              onDragStart={(event) => event.stopPropagation()}
              className={cn(
                "grid place-items-center rounded-[4px] border-2 shadow-sm backdrop-blur-[2px] transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                actionClass,
                selected
                  ? "border-transparent text-white opacity-100"
                  : "border-[#8a94a6] text-[#98a2b3] opacity-0 hover:border-[#54657d] group-hover:opacity-100 group-focus-within:opacity-100",
              )}
              style={{
                backgroundColor: selected ? SELECTION_COLOR : "transparent",
              }}
            >
              <Check className={actionIconClass} strokeWidth={3} />
            </button>
          </Tooltip>
        </div>
      </div>
    );
  };

  const emptyFilter = (title: string, copy: string) => (
    <div className="col-span-full rounded-xl border border-dashed border-[#d5cdbb] bg-surface-muted px-6 py-10 text-center">
      <div className="mx-auto grid size-9 place-items-center rounded-full border border-line bg-surface text-ink-faint">
        <CircleDashed className="size-4" />
      </div>
      <p className="mt-3 text-[12.5px] font-semibold text-ink">{title}</p>
      <p className="mt-1 text-[11px] leading-5 text-ink-soft">{copy}</p>
      <button
        type="button"
        onClick={onShowAll}
        className="mt-3 text-[11px] font-semibold text-accent underline decoration-[#a8d8cf] underline-offset-2 hover:text-accent-strong"
      >
        Show all pages
      </button>
      {contextMenuPortal}
    </div>
  );

  if (view === "source") {
    const pages = sourcePages;
    if (!pages.length) {
      return emptyFilter(
        filter.kind === "document" ? "This document has no pages" : "Nothing in this filter",
        filter.kind === "document"
          ? "Select pages in another view, then assign them to this subdocument."
          : "Every page already has a home in this category.",
      );
    }

    const rows = Math.ceil(pages.length / metrics.columns);
    const totalHeight = rows * metrics.rowPitch - GRID_GAP;
    const firstRow = Math.max(
      0,
      Math.floor((viewport.top - VIRTUAL_OVERSCAN_ROWS * metrics.rowPitch) / metrics.rowPitch),
    );
    const lastRow = Math.min(
      rows - 1,
      Math.floor((viewport.bottom + VIRTUAL_OVERSCAN_ROWS * metrics.rowPitch) / metrics.rowPitch),
    );
    const startIndex = firstRow * metrics.columns;
    const endIndex = Math.min(pages.length - 1, (lastRow + 1) * metrics.columns - 1);

    return (
      <div
        ref={containerRef}
        className="relative w-full"
        style={{ height: totalHeight }}
        onMouseLeave={() => {
          lastHoverPosRef.current = null;
          onHoverDocument?.(null);
        }}
      >
        {pages.slice(startIndex, endIndex + 1).map((page, sliceIndex) => {
          const pageIndex = startIndex + sliceIndex;
          const row = Math.floor(pageIndex / metrics.columns);
          const column = pageIndex % metrics.columns;
          return renderCard(page, undefined, "", {
            left: column * (metrics.cardWidth + GRID_GAP),
            top: row * metrics.rowPitch,
            width: metrics.cardWidth,
            height: metrics.cardHeight,
          });
        })}
        {contextMenuPortal}
      </div>
    );
  }

  const renderSection = (section: GridSection, style: CSSProperties) => {
    const { title, pages } = section;
    const color = section.index != null ? segmentColor(section.index) : null;
    const sectionHighlighted =
      section.owner != null && highlightedDocumentIds.has(section.owner.id);
    return (
      <section key={section.key} className="absolute inset-x-0 min-w-0" style={style}>
        <div
          className={cn(
            "mb-2 flex h-7 flex-nowrap items-center gap-x-2.5 border-b border-line-soft pb-1.5",
            sectionHighlighted && "rounded-t-md",
          )}
          style={sectionHighlighted && color ? { backgroundColor: color.soft } : undefined}
        >
          {color ? (
            <span
              className="grid size-5 shrink-0 place-items-center rounded text-[9px] font-bold text-white"
              style={{ backgroundColor: color.solid }}
            >
              {(section.index ?? 0) + 1}
            </span>
          ) : section.excluded ? (
            <span className="grid size-5 shrink-0 place-items-center rounded border border-[#cfc7b7] bg-[#e6e0d4] text-[#7f7665]">
              <Ban className="size-3" />
            </span>
          ) : (
            <span className="grid size-5 shrink-0 place-items-center rounded border border-[#e5c5c0] bg-danger-soft text-danger">
              <TriangleAlert className="size-3" />
            </span>
          )}
          <h3 className="min-w-0 truncate text-[12px] font-semibold text-ink" title={title}>
            {title}
          </h3>
          <span className="shrink-0 rounded-full border border-line bg-surface px-1.5 py-0.5 text-[9.5px] tabular-nums text-ink-soft">
            {pages.length} {pages.length === 1 ? "page" : "pages"}
          </span>
          {pages.length ? (
            <span
              className="hidden min-w-0 truncate text-[9.5px] tabular-nums text-ink-faint md:block"
              title={formatCompactRanges(pages, 20)}
            >
              {formatCompactRanges(pages, 6)}
            </span>
          ) : null}
          {section.warning ? (
            <span className="ml-auto shrink-0 rounded-full border border-[#e6c796] bg-warn-soft px-2 py-0.5 text-[9px] font-medium text-[#87500a]">
              Needs attention
            </span>
          ) : null}
        </div>
        {pages.length ? (
          <div
            className="grid"
            style={{
              gridTemplateColumns: `repeat(${metrics.columns}, ${metrics.cardWidth}px)`,
              gap: GRID_GAP,
            }}
          >
            {pages.map((page) =>
              renderCard(page, section.owner, section.owner ? `-${section.owner.id}` : ""),
            )}
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-[#d8cfbd] bg-surface-muted px-4 py-5 text-[11px] leading-5 text-ink-faint">
            {section.emptyCopy ?? "No pages in this section."}
          </div>
        )}
      </section>
    );
  };

  if (!sections.length) {
    return (
      <div className="rounded-xl border border-dashed border-[#d8cfbd] bg-surface-muted px-6 py-8 text-center text-[11px] leading-5 text-ink-faint">
        No subdocuments have been created. Add one in the sidebar to start grouping pages.
        {contextMenuPortal}
      </div>
    );
  }

  const visibleSections = sectionMetrics.filter(
    (metric) =>
      metric.offset + metric.height >= viewport.top - VIRTUAL_OVERSCAN_PX &&
      metric.offset <= viewport.bottom + VIRTUAL_OVERSCAN_PX,
  );

  return (
    <div
      ref={containerRef}
      className="relative w-full"
      style={{ height: totalSectionHeight }}
      onMouseLeave={() => {
        lastHoverPosRef.current = null;
        onHoverDocument?.(null);
      }}
    >
      {visibleSections.map((metric) =>
        renderSection(metric.section, { top: metric.offset, height: metric.height }),
      )}
      {contextMenuPortal}
    </div>
  );
}

function ContextMenuItem({
  icon,
  label,
  disabled = false,
  danger = false,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  disabled?: boolean;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[11.5px] outline-none transition-colors hover:bg-paper-deep focus-visible:bg-paper-deep disabled:pointer-events-none disabled:opacity-40",
        danger ? "text-danger hover:bg-danger-soft/60" : "text-ink-soft hover:text-ink",
      )}
    >
      <span className="shrink-0">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </button>
  );
}

function resolveSourcePages(
  filter: SplitFilter,
  documents: Segment[],
  analysis: SplitAnalysis,
  pageCount: number,
): number[] {
  switch (filter.kind) {
    case "all":
      return Array.from({ length: pageCount }, (_, index) => index + 1);
    case "document": {
      const document = documents.find((item) => item.id === filter.documentId);
      return document ? (analysis.pagesForDocument.get(document.id) ?? []) : [];
    }
    case "missing":
      return analysis.missingPages;
    case "duplicates":
      return analysis.duplicatePages;
    case "excluded":
      return [...analysis.excludedSet].sort((a, b) => a - b);
  }
}

function StatusChip({
  children,
  tone,
  icon,
}: {
  children: ReactNode;
  tone: "danger" | "muted" | "neutral";
  icon?: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 rounded-[3px] border px-1 py-0.5 text-[8px] font-semibold leading-3 shadow-sm backdrop-blur-[1px]",
        tone === "danger" && "border-[#7e1e16] bg-[#b42318] text-white",
        tone === "muted" && "border-[#776f5f] bg-[#8f8675]/95 text-white",
        tone === "neutral" && "border-[#a79e8c] bg-[#f7f4eb]/95 text-[#655d4f]",
      )}
    >
      {icon}
      {children}
    </span>
  );
}
