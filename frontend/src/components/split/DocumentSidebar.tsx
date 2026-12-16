import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import {
  ArrowDown,
  ArrowUp,
  Combine,
  Pencil,
  Plus,
  Scissors,
  Search,
  Trash2,
  X,
} from "lucide-react";
import type { Segment } from "@/api/types";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Thumbnail } from "@/components/ui/Thumbnail";
import { Tooltip } from "@/components/ui/Tooltip";
import { segmentColor } from "@/lib/colors";
import { filterAndSortDocuments, type DocumentSort } from "@/lib/documentSearch";
import type { SplitAnalysis } from "@/lib/split";
import { hasRealPointerMovement, type PointerPosition } from "@/lib/pointerHover";
import { cn, formatCompactRanges } from "@/lib/utils";

interface DocumentSidebarProps {
  documentId: string;
  documents: Segment[];
  analysis: SplitAnalysis;
  imageVersion?: string;
  selectedDocumentId?: string;
  sort: DocumentSort;
  onSortChange: (sort: DocumentSort) => void;
  expandedDocumentId?: string | null;
  highlightedDocumentId?: string | null;
  syncDocumentId?: string | null;
  syncToken?: number;
  draggedPages?: number[] | null;
  onDropPages?: (pages: number[], documentId: string) => void;
  onSelectDocument: (documentId: string) => void;
  onCardActivate?: (documentId: string) => void;
  onHoverDocument?: (documentId: string) => void;
  onLeaveDocument?: () => void;
  onAdd: () => void;
  onRename: (documentId: string, title: string) => void;
  onMerge: (documentId: string) => void;
  onMove: (documentId: string, direction: -1 | 1) => void;
  onDelete: (document: Segment) => void;
  onSplitFirst: (documentId: string) => void;
}

const ROW_GAP = 8;
const OVERSCAN_PX = 640;

function parseDraggedPages(event: DragEvent<HTMLDivElement>): number[] | null {
  try {
    const raw = event.dataTransfer.getData("application/x-document-sorter-pages");
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const pages = parsed.filter((page): page is number => typeof page === "number");
    return pages.length ? pages : null;
  } catch {
    return null;
  }
}

export function DocumentSidebar({
  documentId,
  documents,
  analysis,
  imageVersion,
  selectedDocumentId,
  sort,
  onSortChange,
  expandedDocumentId = null,
  highlightedDocumentId,
  syncDocumentId,
  syncToken = 0,
  draggedPages = null,
  onDropPages,
  onSelectDocument,
  onCardActivate,
  onHoverDocument,
  onLeaveDocument,
  onAdd,
  onRename,
  onMerge,
  onMove,
  onDelete,
  onSplitFirst,
}: DocumentSidebarProps) {
  const [query, setQuery] = useState("");
  const [measuredHeights, setMeasuredHeights] = useState<Record<string, number>>({});
  const reportRowHeight = useCallback((key: string, height: number) => {
    setMeasuredHeights((current) => {
      const existing = current[key];
      if (existing != null && Math.abs(existing - height) < 2) return current;
      return { ...current, [key]: height };
    });
  }, []);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(480);
  const [viewportWidth, setViewportWidth] = useState(288);
  const listRef = useRef<HTMLDivElement>(null);
  const lastHoverPosRef = useRef<PointerPosition | null>(null);
  const [dropDocumentId, setDropDocumentId] = useState<string | null>(null);

  const handleRowDrop = (documentId: string, event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDropDocumentId(null);
    const pages = parseDraggedPages(event) ?? draggedPages ?? [];
    if (pages.length) onDropPages?.(pages, documentId);
  };

  const visible = useMemo(
    () => filterAndSortDocuments(documents, query, sort),
    [documents, query, sort],
  );

  const metrics = useMemo(() => {
    return visible.reduce<
      Array<{
        document: Segment;
        index: number;
        offset: number;
        height: number;
        expanded: boolean;
        pages: number[];
        titleLines: number;
      }>
    >((rows, { document, index }) => {
      const pages = analysis.pagesForDocument.get(document.id) ?? [];
      // Expansion follows explicit clicks only (filter chip or card body),
      // never hover or grid scrolling.
      const expanded = selectedDocumentId === document.id || expandedDocumentId === document.id;
      const titleLines = titleLineCount(document.title, index, viewportWidth);
      const compactHeight = 42 + titleLines * 17 + 4;
      const estimatedHeight = expanded ? compactHeight + (pages.length ? 94 : 82) : compactHeight;
      // Rows report their true height when content overflows the estimate
      // (keyed by expanded state and list width); never shrink below it.
      const measuredHeight =
        measuredHeights[`${document.id}|${expanded ? "x" : "c"}|${viewportWidth}`];
      const height = Math.max(estimatedHeight, measuredHeight ?? 0);
      const previous = rows[rows.length - 1];
      const offset = previous ? previous.offset + previous.height + ROW_GAP : 0;
      return [...rows, { document, index, offset, height, expanded, pages, titleLines }];
    }, []);
  }, [visible, analysis, selectedDocumentId, expandedDocumentId, viewportWidth, measuredHeights]);

  const totalHeight = metrics.length
    ? metrics[metrics.length - 1].offset + metrics[metrics.length - 1].height
    : 0;

  const { startIndex, endIndex } = useMemo(() => {
    if (!metrics.length) return { startIndex: 0, endIndex: -1 };
    const windowTop = scrollTop - OVERSCAN_PX;
    const windowBottom = scrollTop + viewportHeight + OVERSCAN_PX;
    let start = metrics.findIndex((metric) => metric.offset + metric.height > windowTop);
    if (start < 0) start = metrics.length - 1;
    let end = start;
    while (end + 1 < metrics.length && metrics[end + 1].offset < windowBottom) end += 1;
    return { startIndex: start, endIndex: end };
  }, [metrics, scrollTop, viewportHeight]);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const update = () => {
      setViewportHeight(Math.max(160, list.clientHeight));
      setViewportWidth(Math.max(160, list.clientWidth));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(list);
    return () => observer.disconnect();
  }, []);

  const scrollToDocument = (targetId: string | undefined | null, center: boolean) => {
    if (!targetId) return;
    const list = listRef.current;
    const metricIndex = metrics.findIndex((metric) => metric.document.id === targetId);
    if (!list || metricIndex < 0) return;
    const metric = metrics[metricIndex];
    const top = metric.offset;
    const bottom = metric.offset + metric.height;
    if (!center && top >= list.scrollTop && bottom <= list.scrollTop + list.clientHeight) return;
    const nextTop = center ? top - list.clientHeight / 2 + metric.height / 2 : top - 12;
    list.scrollTo({ top: Math.max(0, nextTop), behavior: "auto" });
  };

  useEffect(() => {
    scrollToDocument(selectedDocumentId, false);
    // metrics changes with rename/selection; scroll only when the target selection changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDocumentId]);

  // Clicking a page card in the grid syncs the panel: scroll its subdocument
  // into view (hovering/highlighting never scrolls).
  useEffect(() => {
    if (!syncToken) return;
    scrollToDocument(syncDocumentId, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncToken]);

  const resetScroll = () => {
    if (listRef.current) listRef.current.scrollTop = 0;
    setScrollTop(0);
  };

  const handleRowHover = (event: MouseEvent<HTMLDivElement>, targetId: string) => {
    const last = lastHoverPosRef.current;
    lastHoverPosRef.current = { x: event.clientX, y: event.clientY };
    if (
      !hasRealPointerMovement(event.clientX, event.clientY, event.movementX, event.movementY, last)
    ) {
      return;
    }
    onHoverDocument?.(targetId);
  };

  return (
    <aside className="flex h-full min-h-0 flex-col">
      <div className="mb-2.5 flex items-end justify-between gap-2 px-0.5">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">
            Subdocuments
          </p>
          <p className="mt-0.5 text-[11px] text-ink-soft">
            {documents.length ? "Each color becomes one PDF." : "Create the first output document."}
          </p>
        </div>
        <span className="inline-flex size-6 items-center justify-center rounded-full border border-line bg-surface px-1 text-[10px] font-semibold tabular-nums text-ink-soft">
          {documents.length}
        </span>
      </div>

      <div className="mb-2 space-y-1.5 px-0.5">
        <div className="flex h-8 items-center gap-2 rounded-md border border-line bg-surface px-2 shadow-[0_1px_1px_rgb(60_50_30/0.03)]">
          <Search className="size-3.5 shrink-0 text-ink-faint" aria-hidden="true" />
          <input
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              resetScroll();
            }}
            placeholder="Search title, page or #"
            aria-label="Search subdocuments"
            className="min-w-0 flex-1 bg-transparent text-[11.5px] text-ink placeholder:text-ink-faint focus:outline-none"
          />
          {query ? (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                resetScroll();
              }}
              aria-label="Clear subdocument search"
              className="grid size-5 shrink-0 place-items-center rounded text-ink-faint hover:bg-paper-deep hover:text-ink"
            >
              <X className="size-3" />
            </button>
          ) : null}
        </div>
        <div className="flex items-center gap-1.5">
          <label htmlFor="document-sort" className="sr-only">
            Sort subdocuments
          </label>
          <select
            id="document-sort"
            value={sort}
            onChange={(event) => {
              onSortChange(event.target.value as DocumentSort);
              resetScroll();
            }}
            className="h-7 min-w-0 flex-1 rounded-md border border-line bg-surface px-1.5 text-[11px] text-ink-soft shadow-[0_1px_1px_rgb(60_50_30/0.03)] focus:outline-none focus:ring-2 focus:ring-accent/30"
          >
            <option value="source">Source order</option>
            <option value="title">Title A–Z</option>
            <option value="pages-desc">Most pages</option>
            <option value="pages-asc">Fewest pages</option>
          </select>
          <span className="shrink-0 text-[9.5px] tabular-nums text-ink-faint">
            {visible.length.toLocaleString()} shown
          </span>
        </div>
      </div>

      <div
        ref={listRef}
        onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
        onMouseLeave={() => {
          lastHoverPosRef.current = null;
          onLeaveDocument?.();
        }}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1"
        aria-label="Subdocuments"
      >
        {metrics.length ? (
          <div className="relative" style={{ height: totalHeight }}>
            {metrics.slice(startIndex, endIndex + 1).map((metric) => (
              <SidebarRow
                key={metric.document.id}
                documentId={documentId}
                document={metric.document}
                index={metric.index}
                pages={metric.pages}
                expanded={metric.expanded}
                titleLines={metric.titleLines}
                selected={selectedDocumentId === metric.document.id}
                highlighted={highlightedDocumentId === metric.document.id}
                isDropTarget={draggedPages != null && dropDocumentId === metric.document.id}
                dragPageCount={draggedPages?.length ?? null}
                imageVersion={imageVersion}
                isFirst={metric.index === 0}
                isLast={metric.index === documents.length - 1}
                style={{ top: metric.offset, height: metric.height }}
                measureKey={`${metric.document.id}|${metric.expanded ? "x" : "c"}|${viewportWidth}`}
                onHeightMeasured={reportRowHeight}
                onSelectDocument={onSelectDocument}
                onCardActivate={onCardActivate}
                onRowHover={handleRowHover}
                onRowLeave={() => onLeaveDocument?.()}
                onRowDragOver={(documentId) => setDropDocumentId(documentId)}
                onRowDragLeave={(documentId) =>
                  setDropDocumentId((current) => (current === documentId ? null : current))
                }
                onRowDrop={handleRowDrop}
                onRename={onRename}
                onMerge={onMerge}
                onMove={onMove}
                onDelete={onDelete}
                onSplitFirst={onSplitFirst}
              />
            ))}
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-[#d8cfbd] bg-surface-muted px-3 py-5 text-center">
            <p className="text-[11px] font-medium text-ink-soft">
              {documents.length ? "No subdocuments match" : "No subdocuments yet"}
            </p>
            <p className="mt-1 text-[10px] leading-4 text-ink-faint">
              {documents.length
                ? "Try a different title, page number, or document number."
                : "Add a document, select pages in the grid, then assign them to it."}
            </p>
          </div>
        )}
      </div>

      <Button
        variant="secondary"
        size="sm"
        className="mt-2 w-full shrink-0 justify-start"
        onClick={onAdd}
      >
        <Plus className="size-3.5" />
        Add subdocument
      </Button>
    </aside>
  );
}

function titleLineCount(title: string, index: number, listWidth: number): number {
  const text = (title.trim() || `Document ${index + 1}`).replace(/\s+/g, " ");
  const available = Math.max(120, listWidth - 64);
  const capacity = Math.max(12, Math.floor(available / 7.3));
  // Simulate greedy word wrapping (words longer than a line break anywhere,
  // matching the title's overflow-wrap) so long titles are not undercounted.
  let lines = 1;
  let column = 0;
  for (const word of text.split(" ")) {
    if (!word) continue;
    let remaining = word.length;
    if (column > 0) {
      if (column + 1 + remaining <= capacity) {
        column += 1 + remaining;
        remaining = 0;
      } else {
        lines += 1;
      }
    }
    if (remaining > 0) {
      while (remaining > capacity) {
        lines += 1;
        remaining -= capacity;
      }
      column = remaining;
    }
  }
  return lines;
}

function SidebarRow({
  documentId,
  document,
  index,
  pages,
  expanded,
  titleLines,
  selected,
  highlighted,
  isDropTarget,
  dragPageCount,
  imageVersion,
  isFirst,
  isLast,
  style,
  onSelectDocument,
  onCardActivate,
  onRowHover,
  onRowLeave,
  onRowDragOver,
  onRowDragLeave,
  onRowDrop,
  onRename,
  onMerge,
  onMove,
  onDelete,
  onSplitFirst,
  measureKey,
  onHeightMeasured,
}: {
  documentId: string;
  document: Segment;
  index: number;
  pages: number[];
  expanded: boolean;
  titleLines: number;
  selected: boolean;
  highlighted: boolean;
  isDropTarget: boolean;
  dragPageCount: number | null;
  imageVersion?: string;
  isFirst: boolean;
  isLast: boolean;
  style: { top: number; height: number };
  onSelectDocument: (documentId: string) => void;
  onCardActivate?: (documentId: string) => void;
  onRowHover: (event: MouseEvent<HTMLDivElement>, documentId: string) => void;
  onRowLeave: () => void;
  onRowDragOver: (documentId: string) => void;
  onRowDragLeave: (documentId: string) => void;
  onRowDrop: (documentId: string, event: DragEvent<HTMLDivElement>) => void;
  onRename: (documentId: string, title: string) => void;
  onMerge: (documentId: string) => void;
  onMove: (documentId: string, direction: -1 | 1) => void;
  onDelete: (document: Segment) => void;
  onSplitFirst: (documentId: string) => void;
  measureKey: string;
  onHeightMeasured: (key: string, height: number) => void;
}) {
  const color = segmentColor(index);
  const previewPages = pages.slice(0, 5);
  const label = document.title || `Document ${index + 1}`;

  // Title editing is opt-in via the expanded card's Edit control. While
  // editing, keystrokes rename live (so the virtualized row height tracks the
  // draft); Escape restores the title captured when editing started.
  const [editing, setEditing] = useState(false);
  const editSnapshotRef = useRef(document.title);
  const editCancelledRef = useRef(false);
  const titleEditorRef = useRef<HTMLTextAreaElement>(null);

  // The editor only renders while the card is expanded, so it can never be
  // stranded in a collapsed card; re-expanding resumes the session.
  const showEditor = editing && expanded;

  useEffect(() => {
    if (!showEditor) return;
    const editor = titleEditorRef.current;
    if (!editor) return;
    editor.focus();
    editor.select();
  }, [showEditor]);

  // The virtualized row height is estimated; if the rendered content is
  // taller (e.g. a long title wraps to more lines than estimated), report
  // the true height so the card grows to fit instead of clipping. Watching
  // the content wrapper catches title edits, expansion, and width changes.
  const rootRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = rootRef.current;
    const content = contentRef.current;
    if (!root || !content) return;
    const measure = () => {
      if (root.scrollHeight > root.clientHeight + 1) {
        const computed = getComputedStyle(root);
        const needed =
          root.scrollHeight +
          Number.parseFloat(computed.paddingBottom) +
          Number.parseFloat(computed.borderTopWidth) +
          Number.parseFloat(computed.borderBottomWidth);
        onHeightMeasured(measureKey, needed);
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    return () => observer.disconnect();
  }, [measureKey, onHeightMeasured]);

  const startEditing = () => {
    editSnapshotRef.current = document.title;
    editCancelledRef.current = false;
    setEditing(true);
  };

  const cancelEditing = () => {
    editCancelledRef.current = true;
    onRename(document.id, editSnapshotRef.current);
    setEditing(false);
  };

  const commitEditing = () => {
    if (editCancelledRef.current) {
      editCancelledRef.current = false;
      setEditing(false);
      return;
    }
    if (!document.title.trim()) onRename(document.id, `Document ${index + 1}`);
    setEditing(false);
  };

  return (
    <div
      ref={rootRef}
      onClick={() => {
        if (showEditor) return;
        onCardActivate?.(document.id);
      }}
      onMouseEnter={(event) => onRowHover(event, document.id)}
      onMouseLeave={onRowLeave}
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        onRowDragOver(document.id);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          onRowDragLeave(document.id);
        }
      }}
      onDrop={(event) => onRowDrop(document.id, event)}
      style={{
        ...style,
        borderLeftColor: color.solid,
        // Highlighted (or drag-hovered) rows take their own segment color
        // (outline + tint + dropshadow) instead of generic amber.
        ...(highlighted || isDropTarget
          ? {
              borderTopColor: color.solid,
              borderRightColor: color.solid,
              borderBottomColor: color.solid,
              backgroundColor: color.soft,
              boxShadow: `inset 0 0 0 1px ${color.solid}, 0 4px 12px -4px ${color.solid}80`,
            }
          : null),
      }}
      className={cn(
        "group absolute inset-x-0 cursor-pointer overflow-hidden rounded-lg border border-l-[3px] border-line bg-surface p-2.5 shadow-[0_1px_1px_rgb(60_50_30/0.03)] transition-[border-color,background-color]",
        selected ? "border-[#bfb6a4] bg-[#fcf9f1]" : "hover:border-[#d2c9b8] hover:bg-[#fdfbf5]",
      )}
    >
      <div ref={contentRef}>
        <div className="flex items-start gap-2">
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onSelectDocument(document.id);
            }}
            aria-pressed={selected}
            aria-label={`Filter the page grid to ${label}`}
            className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md text-[10px] font-bold text-white shadow-[0_1px_2px_rgb(60_50_30/0.18)] transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            style={{ backgroundColor: color.solid }}
          >
            {index + 1}
          </button>
          {showEditor ? (
            <textarea
              ref={titleEditorRef}
              value={document.title}
              rows={titleLines}
              aria-label={`Title for subdocument ${index + 1}`}
              title="Enter to save · Esc to cancel"
              onClick={(event) => event.stopPropagation()}
              onChange={(event) => onRename(document.id, event.target.value)}
              onBlur={commitEditing}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  event.currentTarget.blur();
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  cancelEditing();
                }
              }}
              className="min-w-0 flex-1 resize-none overflow-hidden rounded border border-[#b9d7ce] bg-surface px-1 py-0.5 text-[12.5px] font-semibold leading-[17px] text-ink transition-colors [overflow-wrap:anywhere] focus:outline-none"
              placeholder={`Document ${index + 1}`}
            />
          ) : (
            <p
              title={label}
              className="min-w-0 flex-1 px-1 py-0.5 text-[12.5px] font-semibold leading-[17px] text-ink [overflow-wrap:anywhere]"
            >
              {label}
            </p>
          )}
        </div>

        <div className="mt-1 flex h-4 items-center gap-1.5 pl-8">
          <p
            className="min-w-0 flex-1 truncate text-[9.5px] leading-4 tabular-nums text-ink-faint"
            title={formatCompactRanges(pages, 12)}
          >
            {pages.length ? formatCompactRanges(pages, 4) : "No pages assigned"}
          </p>
          {pages.length === 0 ? (
            <Badge tone="warn" className="shrink-0 px-1.5 py-0 text-[9px]">
              Empty
            </Badge>
          ) : null}
          {isDropTarget && dragPageCount ? (
            <span
              className="shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold text-white"
              style={{ backgroundColor: color.solid }}
            >
              Drop to assign {dragPageCount} {dragPageCount === 1 ? "page" : "pages"}
            </span>
          ) : null}
          <span className="shrink-0 rounded-full bg-paper-deep px-1.5 py-0.5 text-[9.5px] font-medium tabular-nums text-ink-soft">
            {pages.length}
          </span>
        </div>

        {expanded ? (
          <>
            {previewPages.length ? (
              <div className="mt-2 flex items-center gap-1 overflow-hidden pl-8">
                {previewPages.map((page) => (
                  <Thumbnail
                    key={page}
                    documentId={documentId}
                    page={page}
                    version={imageVersion}
                    alt={`${label} page ${page}`}
                    className="page-paper h-[42px] w-[33px] shrink-0 rounded-[2px] border border-[#e1dbcf]"
                  />
                ))}
                {pages.length > previewPages.length ? (
                  <span className="ml-1 text-[9px] tabular-nums text-ink-faint">
                    +{pages.length - previewPages.length}
                  </span>
                ) : null}
              </div>
            ) : (
              <div className="ml-8 mt-2 rounded border border-dashed border-[#dbd3c2] px-2 py-1.5 text-[9.5px] leading-4 text-ink-faint">
                Select pages below, then assign them here.
              </div>
            )}

            <div className="mt-2 flex items-center gap-0.5 border-t border-line-soft pl-7 pt-1.5">
              <SidebarAction
                label="Move up"
                disabled={isFirst}
                onClick={(event) => {
                  event.stopPropagation();
                  onMove(document.id, -1);
                }}
              >
                <ArrowUp className="size-3" />
              </SidebarAction>
              <SidebarAction
                label="Move down"
                disabled={isLast}
                onClick={(event) => {
                  event.stopPropagation();
                  onMove(document.id, 1);
                }}
              >
                <ArrowDown className="size-3" />
              </SidebarAction>
              <SidebarAction
                label="Merge with next"
                disabled={isLast}
                onClick={(event) => {
                  event.stopPropagation();
                  onMerge(document.id);
                }}
              >
                <Combine className="size-3" />
              </SidebarAction>
              <SidebarAction
                label="Separate first page"
                disabled={pages.length < 2}
                onClick={(event) => {
                  event.stopPropagation();
                  onSplitFirst(document.id);
                }}
              >
                <Scissors className="size-3" />
              </SidebarAction>
              <SidebarAction
                label={editing ? "Editing title…" : "Edit title"}
                disabled={editing}
                onClick={(event) => {
                  event.stopPropagation();
                  startEditing();
                }}
                className="ml-auto"
              >
                <Pencil className="size-3" />
              </SidebarAction>
              <SidebarAction
                label="Delete subdocument"
                danger
                onClick={(event) => {
                  event.stopPropagation();
                  onDelete(document);
                }}
              >
                <Trash2 className="size-3" />
              </SidebarAction>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}

function SidebarAction({
  label,
  children,
  onClick,
  disabled,
  danger,
  className,
}: {
  label: string;
  children: ReactNode;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  danger?: boolean;
  className?: string;
}) {
  return (
    <Tooltip content={label}>
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-label={label}
        className={cn(
          "grid size-6 shrink-0 place-items-center rounded text-ink-faint transition-colors hover:bg-paper-deep hover:text-ink disabled:pointer-events-none disabled:opacity-30",
          danger && "hover:bg-danger-soft hover:text-danger",
          className,
        )}
      >
        {children}
      </button>
    </Tooltip>
  );
}
