import type { MouseEvent, ReactNode } from "react";
import { ArrowDown, ArrowUp, Combine, Plus, Scissors, Trash2 } from "lucide-react";
import type { Segment } from "@/api/types";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Thumbnail } from "@/components/ui/Thumbnail";
import { Tooltip } from "@/components/ui/Tooltip";
import { segmentColor } from "@/lib/colors";
import type { SplitAnalysis } from "@/lib/split";
import { cn, formatCompactRanges } from "@/lib/utils";

interface DocumentSidebarProps {
  documentId: string;
  documents: Segment[];
  analysis: SplitAnalysis;
  imageVersion?: string;
  selectedDocumentId?: string;
  showHeader?: boolean;
  onSelectDocument: (documentId: string) => void;
  onAdd: () => void;
  onRename: (documentId: string, title: string) => void;
  onMerge: (documentId: string) => void;
  onMove: (documentId: string, direction: -1 | 1) => void;
  onDelete: (document: Segment) => void;
  onSplitFirst: (documentId: string) => void;
}

export function DocumentSidebar({
  documentId,
  documents,
  analysis,
  imageVersion,
  selectedDocumentId,
  showHeader = true,
  onSelectDocument,
  onAdd,
  onRename,
  onMerge,
  onMove,
  onDelete,
  onSplitFirst,
}: DocumentSidebarProps) {
  return (
    <aside className="min-w-0">
      {showHeader ? (
        <div className="mb-2.5 flex items-end justify-between gap-2 px-0.5">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">
              Subdocuments
            </p>
            <p className="mt-0.5 text-[11px] text-ink-soft">
              {documents.length
                ? "Each color becomes one PDF."
                : "Create the first output document."}
            </p>
          </div>
          <span className="inline-flex size-6 items-center justify-center rounded-full border border-line bg-surface text-[10px] font-semibold tabular-nums text-ink-soft">
            {documents.length}
          </span>
        </div>
      ) : null}

      <div className="space-y-2">
        {documents.map((document, index) => {
          const color = segmentColor(index);
          const selected = selectedDocumentId === document.id;
          const pages = analysis.pagesForDocument.get(document.id) ?? [];
          const previewPages = pages.slice(0, 5);
          return (
            <div
              key={document.id}
              onClick={() => onSelectDocument(document.id)}
              style={{
                borderLeftColor: color.solid,
                boxShadow: selected ? `inset 3px 0 0 ${color.solid}` : undefined,
              }}
              className={cn(
                "group cursor-pointer rounded-lg border border-l-[3px] border-line bg-surface p-2.5 shadow-[0_1px_1px_rgb(60_50_30/0.03)] transition-[border-color,background-color,box-shadow]",
                selected
                  ? "border-[#bfb6a4] bg-[#fcf9f1]"
                  : "hover:border-[#d2c9b8] hover:bg-[#fdfbf5]",
              )}
            >
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onSelectDocument(document.id);
                  }}
                  aria-pressed={selected}
                  aria-label={`Filter the page grid to ${document.title || `Document ${index + 1}`}`}
                  className="grid size-6 shrink-0 place-items-center rounded-md text-[10px] font-bold text-white shadow-[0_1px_2px_rgb(60_50_30/0.18)] transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  style={{ backgroundColor: color.solid }}
                >
                  {index + 1}
                </button>
                <input
                  value={document.title}
                  aria-label={`Title for subdocument ${index + 1}`}
                  onClick={(event) => event.stopPropagation()}
                  onChange={(event) => onRename(document.id, event.target.value)}
                  onBlur={() => {
                    if (!document.title.trim()) onRename(document.id, `Document ${index + 1}`);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === "Escape") {
                      event.currentTarget.blur();
                    }
                  }}
                  className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 py-0.5 text-[12.5px] font-semibold text-ink transition-colors hover:border-line-soft focus:border-[#b9d7ce] focus:bg-surface focus:outline-none"
                  placeholder={`Document ${index + 1}`}
                />
                <span className="shrink-0 rounded-full bg-paper-deep px-1.5 py-0.5 text-[9.5px] font-medium tabular-nums text-ink-soft">
                  {pages.length}
                </span>
              </div>

              <div className="mt-1 flex min-h-[16px] items-center gap-1.5 pl-8">
                <p
                  className="truncate text-[9.5px] leading-4 tabular-nums text-ink-faint"
                  title={formatCompactRanges(pages, 12)}
                >
                  {pages.length ? formatCompactRanges(pages, 4) : "No pages assigned"}
                </p>
                {pages.length === 0 ? (
                  <Badge tone="warn" className="px-1.5 py-0 text-[9px]">
                    Empty
                  </Badge>
                ) : null}
              </div>

              {previewPages.length ? (
                <div className="mt-2 flex items-center gap-1 overflow-hidden pl-8">
                  {previewPages.map((page) => (
                    <Thumbnail
                      key={page}
                      documentId={documentId}
                      page={page}
                      version={imageVersion}
                      alt={`${document.title || "Document"} page ${page}`}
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
                  disabled={index === 0}
                  onClick={(event) => {
                    event.stopPropagation();
                    onMove(document.id, -1);
                  }}
                >
                  <ArrowUp className="size-3" />
                </SidebarAction>
                <SidebarAction
                  label="Move down"
                  disabled={index === documents.length - 1}
                  onClick={(event) => {
                    event.stopPropagation();
                    onMove(document.id, 1);
                  }}
                >
                  <ArrowDown className="size-3" />
                </SidebarAction>
                <SidebarAction
                  label="Merge with next"
                  disabled={index === documents.length - 1}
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
                  label="Delete subdocument"
                  danger
                  onClick={(event) => {
                    event.stopPropagation();
                    onDelete(document);
                  }}
                  className="ml-auto"
                >
                  <Trash2 className="size-3" />
                </SidebarAction>
              </div>
            </div>
          );
        })}

        {!documents.length ? (
          <div className="rounded-lg border border-dashed border-[#d8cfbd] bg-surface-muted px-3 py-5 text-center">
            <p className="text-[11px] font-medium text-ink-soft">No subdocuments yet</p>
            <p className="mt-1 text-[10px] leading-4 text-ink-faint">
              Add a document, select pages in the grid, then assign them to it.
            </p>
          </div>
        ) : null}

        <Button variant="secondary" size="sm" className="w-full justify-start" onClick={onAdd}>
          <Plus className="size-3.5" />
          Add subdocument
        </Button>
      </div>

      <div className="mt-3 rounded-lg border border-line-soft bg-surface-muted px-3 py-2.5">
        <p className="text-[9.5px] leading-4 text-ink-soft">
          <span className="font-semibold text-ink">{analysis.assignedCount.toLocaleString()}</span>{" "}
          assigned · <span className="font-semibold text-ink">{analysis.excludedCount}</span>{" "}
          excluded ·{" "}
          <span
            className={
              analysis.missingPages.length ? "font-semibold text-warn" : "font-semibold text-ink"
            }
          >
            {analysis.missingPages.length}
          </span>{" "}
          missing
        </p>
      </div>
    </aside>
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
          "grid size-6 place-items-center rounded text-ink-faint transition-colors hover:bg-paper-deep hover:text-ink disabled:pointer-events-none disabled:opacity-30",
          danger && "hover:bg-danger-soft hover:text-danger",
          className,
        )}
      >
        {children}
      </button>
    </Tooltip>
  );
}
