import { useState, type FormEvent, type ReactNode } from "react";
import {
  AlertCircle,
  ArrowRight,
  Ban,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleDashed,
  Copy,
  FileDown,
  FileUp,
  Grid2X2,
  Grid3X3,
  LayoutGrid,
  LoaderCircle,
  Maximize2,
  PanelLeft,
  Rows3,
  ShieldCheck,
  SlidersHorizontal,
  TriangleAlert,
} from "lucide-react";
import type { Segment } from "@/api/types";
import type { SplitSaveStatus } from "@/hooks/useSplitDraft";
import { CoverageRibbon } from "@/components/split/CoverageRibbon";
import { DocumentPicker } from "@/components/split/DocumentPicker";
import type { PageCardSize, SplitFilter, SplitView } from "@/components/split/types";
import { Button } from "@/components/ui/Button";
import { Tooltip } from "@/components/ui/Tooltip";
import { segmentColor } from "@/lib/colors";
import type { SplitAnalysis } from "@/lib/split";
import { clamp, cn } from "@/lib/utils";

interface SplitSubheaderProps {
  documents: Segment[];
  analysis: SplitAnalysis;
  pageCount: number;
  saveStatus: SplitSaveStatus;
  saveError: string | null;
  onRetrySave: () => void;
  view: SplitView;
  onViewChange: (view: SplitView) => void;
  cardSize: PageCardSize;
  onCardSizeChange: (size: PageCardSize) => void;
  currentPage: number | null;
  currentDocument: Segment | null;
  currentDocumentIndex: number;
  onJumpDocument: (documentId: string) => void;
  onPreviousDocument: () => void;
  onNextDocument: () => void;
  filter: SplitFilter;
  onFilterChange: (filter: SplitFilter) => void;
  onJump: (page: number) => void;
  onOpenValidation: () => void;
  onOpenImport: () => void;
  onOpenExport: () => void;
  onReview: () => void;
  onToggleSidebar: () => void;
  sidebarOpen: boolean;
}

function Count({
  value,
  label,
  className,
  marker,
}: {
  value: number;
  label: string;
  className?: string;
  marker: string;
}) {
  return (
    <span className={cn("inline-flex items-center gap-1.5", className)}>
      <span className={cn("size-1.5 shrink-0 rounded-[1px]", marker)} aria-hidden="true" />
      <span className="font-semibold tabular-nums text-ink">{value.toLocaleString()}</span>
      <span>{label}</span>
    </span>
  );
}

export function SplitSubheader({
  documents,
  analysis,
  pageCount,
  saveStatus,
  saveError,
  onRetrySave,
  view,
  onViewChange,
  cardSize,
  onCardSizeChange,
  currentPage,
  currentDocument,
  currentDocumentIndex,
  onJumpDocument,
  onPreviousDocument,
  onNextDocument,
  filter,
  onFilterChange,
  onJump,
  onOpenValidation,
  onOpenImport,
  onOpenExport,
  onReview,
  onToggleSidebar,
  sidebarOpen,
}: SplitSubheaderProps) {
  const [jumpValue, setJumpValue] = useState("");
  const selectedDocument =
    filter.kind === "document"
      ? documents.find((document) => document.id === filter.documentId)
      : null;
  const selectedIndex = selectedDocument
    ? documents.findIndex((document) => document.id === selectedDocument.id)
    : 0;

  const submitJump = (event: FormEvent) => {
    event.preventDefault();
    const parsed = Number.parseInt(jumpValue, 10);
    if (Number.isNaN(parsed)) return;
    onJump(clamp(parsed, 1, pageCount));
    setJumpValue("");
  };

  return (
    <div className="sticky top-14 z-30 border-b border-line bg-paper/95 shadow-[0_8px_18px_-18px_rgb(60_50_30/0.5)] backdrop-blur-md">
      <div className="mx-auto w-full max-w-[1560px] px-4 py-2.5 sm:px-6">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10.5px] text-ink-soft">
            <Count value={analysis.assignedCount} label="assigned" marker="bg-accent" />
            <span className="text-line" aria-hidden="true">
              ·
            </span>
            <Count value={analysis.excludedCount} label="excluded" marker="bg-[#b3aa98]" />
            <span className="text-line" aria-hidden="true">
              ·
            </span>
            <Count value={analysis.missingPages.length} label="missing" marker="bg-[#cfc7b7]" />
            <span className="text-line" aria-hidden="true">
              ·
            </span>
            <Count
              value={analysis.duplicatePages.length}
              label="duplicates"
              marker="bg-danger"
              className={analysis.duplicatePages.length ? "text-danger" : undefined}
            />
          </div>

          <div className="flex items-center gap-2">
            <SaveIndicator status={saveStatus} error={saveError} onRetry={onRetrySave} />
            <button
              type="button"
              onClick={onOpenValidation}
              className={cn(
                "inline-flex h-6 items-center gap-1.5 rounded-full border px-2.5 text-[10.5px] font-medium transition-colors",
                analysis.canExport
                  ? "border-[#a8d8cf] bg-accent-soft text-[#0a625a] hover:bg-[#ccebe5]"
                  : "border-[#e6c796] bg-warn-soft text-[#87500a] hover:bg-[#f8e6c6]",
              )}
            >
              {analysis.canExport ? (
                <>
                  <Check className="size-3" strokeWidth={2.5} />
                  Ready to export
                </>
              ) : (
                <>
                  <TriangleAlert className="size-3" />
                  {analysis.issues.length} {analysis.issues.length === 1 ? "issue" : "issues"}
                </>
              )}
            </button>
          </div>

          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <Button
              variant="ghost"
              size="sm"
              className={cn("xl:hidden", sidebarOpen && "bg-paper-deep text-ink")}
              onClick={onToggleSidebar}
              aria-expanded={sidebarOpen}
            >
              <PanelLeft className="size-3.5" />
              Documents
            </Button>
            <Button variant="ghost" size="sm" onClick={onOpenImport}>
              <FileUp className="size-3.5" />
              <span className="hidden sm:inline">Import YAML</span>
              <span className="sm:hidden">Import</span>
            </Button>
            <Button variant="ghost" size="sm" onClick={onOpenExport}>
              <FileDown className="size-3.5" />
              <span className="hidden sm:inline">Export YAML</span>
              <span className="sm:hidden">Export</span>
            </Button>
            <Button variant="primary" size="sm" onClick={onReview}>
              <ShieldCheck className="size-3.5" />
              Review & export
              <ArrowRight className="size-3.5" />
            </Button>
          </div>
        </div>

        <CoverageRibbon
          documents={documents}
          analysis={analysis}
          pageCount={pageCount}
          onJump={onJump}
          className="mt-2"
        />

        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <div className="flex min-w-0 items-center gap-1.5" aria-live="polite">
            <span
              className="size-2 shrink-0 rounded-full"
              style={{
                backgroundColor: currentDocument
                  ? segmentColor(currentDocumentIndex).solid
                  : currentPage && analysis.excludedSet.has(currentPage)
                    ? "#b3aa98"
                    : "#cfc7b7",
              }}
              aria-hidden="true"
            />
            <span className="truncate text-[10.5px] text-ink-soft">
              {currentPage ? (
                <>
                  <span className="font-semibold tabular-nums text-ink">
                    Page {currentPage.toLocaleString()}
                  </span>
                  {currentDocument ? (
                    <>
                      {" · #"}
                      {(currentDocumentIndex + 1).toLocaleString()}{" "}
                      {currentDocument.title || "Untitled"}
                    </>
                  ) : analysis.excludedSet.has(currentPage) ? (
                    " · Excluded"
                  ) : (
                    " · Unassigned"
                  )}
                </>
              ) : (
                "Scroll to see the current page"
              )}
            </span>
            <button
              type="button"
              onClick={onPreviousDocument}
              disabled={!documents.length || currentDocumentIndex <= 0}
              aria-label="Previous subdocument"
              title="Previous subdocument"
              className="grid size-6 shrink-0 place-items-center rounded-md text-ink-soft transition-colors hover:bg-paper-deep hover:text-ink disabled:pointer-events-none disabled:opacity-35"
            >
              <ChevronLeft className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={onNextDocument}
              disabled={
                !documents.length ||
                currentDocumentIndex < 0 ||
                currentDocumentIndex >= documents.length - 1
              }
              aria-label="Next subdocument"
              title="Next subdocument"
              className="grid size-6 shrink-0 place-items-center rounded-md text-ink-soft transition-colors hover:bg-paper-deep hover:text-ink disabled:pointer-events-none disabled:opacity-35"
            >
              <ChevronRight className="size-3.5" />
            </button>
          </div>

          <div className="ml-auto flex items-center gap-1.5">
            <span className="hidden text-[10px] font-medium text-ink-faint sm:inline">
              Page cards
            </span>
            <div
              className="inline-flex rounded-lg border border-line bg-surface p-0.5 shadow-[0_1px_1px_rgb(60_50_30/0.03)]"
              role="group"
              aria-label="Page card size"
            >
              <CardSizeButton
                active={cardSize === "small"}
                icon={<Grid3X3 className="size-3.5" />}
                label="Small cards"
                onClick={() => onCardSizeChange("small")}
              />
              <CardSizeButton
                active={cardSize === "medium"}
                icon={<Grid2X2 className="size-3.5" />}
                label="Medium cards"
                onClick={() => onCardSizeChange("medium")}
              />
              <CardSizeButton
                active={cardSize === "large"}
                icon={<Maximize2 className="size-3.5" />}
                label="Large cards"
                onClick={() => onCardSizeChange("large")}
              />
            </div>
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1">
            <FilterChip
              active={filter.kind === "all"}
              onClick={() => onFilterChange({ kind: "all" })}
              label="All"
              count={pageCount}
            />
            {selectedDocument ? (
              <FilterChip
                active
                onClick={() =>
                  onFilterChange({ kind: "document", documentId: selectedDocument.id })
                }
                label={selectedDocument.title || "Untitled"}
                count={selectedDocument.pages.length}
                dot={segmentColor(selectedIndex).solid}
              />
            ) : null}
            <FilterChip
              active={filter.kind === "missing"}
              onClick={() => onFilterChange({ kind: "missing" })}
              label="Missing"
              count={analysis.missingPages.length}
              icon={<CircleDashed className="size-3" />}
            />
            <FilterChip
              active={filter.kind === "duplicates"}
              onClick={() => onFilterChange({ kind: "duplicates" })}
              label="Duplicates"
              count={analysis.duplicatePages.length}
              icon={<Copy className="size-3" />}
            />
            <FilterChip
              active={filter.kind === "excluded"}
              onClick={() => onFilterChange({ kind: "excluded" })}
              label="Excluded"
              count={analysis.excludedCount}
              icon={<Ban className="size-3" />}
            />
          </div>

          <div className="ml-auto flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-line bg-surface p-0.5 shadow-[0_1px_1px_rgb(60_50_30/0.03)]">
              <button
                type="button"
                onClick={() => onViewChange("source")}
                aria-pressed={view === "source"}
                className={cn(
                  "inline-flex h-6 items-center gap-1 rounded-md px-2 text-[10.5px] font-medium transition-colors",
                  view === "source"
                    ? "bg-[#ebe5d8] text-ink shadow-sm"
                    : "text-ink-soft hover:text-ink",
                )}
              >
                <LayoutGrid className="size-3" />
                Source order
              </button>
              <button
                type="button"
                onClick={() => onViewChange("document")}
                aria-pressed={view === "document"}
                className={cn(
                  "inline-flex h-6 items-center gap-1 rounded-md px-2 text-[10.5px] font-medium transition-colors",
                  view === "document"
                    ? "bg-[#ebe5d8] text-ink shadow-sm"
                    : "text-ink-soft hover:text-ink",
                )}
              >
                <Rows3 className="size-3" />
                By document
              </button>
            </div>

            <DocumentPicker
              documents={documents}
              onSelect={onJumpDocument}
              heading="Jump to subdocument"
              triggerTitle="Jump to a subdocument"
              triggerClassName="inline-flex h-7 items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 text-[10.5px] font-medium text-ink-soft shadow-[0_1px_1px_rgb(60_50_30/0.03)] transition-colors hover:border-[#c7bead] hover:text-ink disabled:pointer-events-none disabled:opacity-40"
              triggerLabel={
                <>
                  Document
                  <ChevronDown className="size-3.5" />
                </>
              }
            />

            <form onSubmit={submitJump} className="flex items-center gap-1">
              <label htmlFor="jump-page" className="sr-only">
                Jump to page
              </label>
              <div className="flex h-7 items-center overflow-hidden rounded-md border border-line bg-surface">
                <span className="pl-2 text-ink-faint">
                  <SlidersHorizontal className="size-3" />
                </span>
                <input
                  id="jump-page"
                  type="number"
                  min={1}
                  max={pageCount}
                  value={jumpValue}
                  onChange={(event) => setJumpValue(event.target.value)}
                  placeholder="Page"
                  className="h-full w-16 border-0 bg-transparent px-1.5 text-[11px] text-ink placeholder:text-ink-faint focus:outline-none"
                />
                <button
                  type="submit"
                  className="h-full border-l border-line px-2 text-[10px] font-medium text-ink-soft transition-colors hover:bg-paper-deep hover:text-ink"
                >
                  Go
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}

function CardSizeButton({
  active,
  icon,
  label,
  onClick,
}: {
  active: boolean;
  icon: ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        "grid size-6 place-items-center rounded-md transition-colors",
        active ? "bg-[#ebe5d8] text-ink shadow-sm" : "text-ink-soft hover:text-ink",
      )}
    >
      {icon}
    </button>
  );
}

function SaveIndicator({
  status,
  error,
  onRetry,
}: {
  status: SplitSaveStatus;
  error: string | null;
  onRetry: () => void;
}) {
  if (status === "error") {
    return (
      <Tooltip content={error ?? "The last change could not be saved."}>
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex h-6 items-center gap-1.5 rounded-full border border-[#e7b6b0] bg-danger-soft px-2 text-[10.5px] font-medium text-danger transition-colors hover:bg-[#f9deda]"
        >
          <AlertCircle className="size-3" />
          Save failed · Retry
        </button>
      </Tooltip>
    );
  }
  if (status === "saving") {
    return (
      <span className="inline-flex items-center gap-1.5 text-[10.5px] text-ink-soft" role="status">
        <LoaderCircle className="size-3 animate-spin" />
        Saving…
      </span>
    );
  }
  if (status === "saved") {
    return (
      <span className="inline-flex items-center gap-1.5 text-[10.5px] text-ink-faint" role="status">
        <Check className="size-3 text-accent" />
        Saved
      </span>
    );
  }
  return <span className="text-[10.5px] text-ink-faint">—</span>;
}

function FilterChip({
  active,
  onClick,
  label,
  count,
  icon,
  dot,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count: number;
  icon?: ReactNode;
  dot?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "inline-flex h-6 items-center gap-1.5 rounded-full border px-2 text-[10.5px] font-medium transition-colors",
        active
          ? "border-[#2b3631] bg-[#2b3631] text-[#f7f4ea]"
          : "border-line bg-surface text-ink-soft hover:border-[#c7bead] hover:text-ink",
      )}
    >
      {dot ? (
        <span
          className="size-1.5 rounded-full"
          style={{ backgroundColor: dot }}
          aria-hidden="true"
        />
      ) : null}
      {icon}
      <span className="max-w-[160px] truncate">{label}</span>
      <span className={cn("tabular-nums", active ? "text-[#d7d2c4]" : "text-ink-faint")}>
        {count.toLocaleString()}
      </span>
    </button>
  );
}
