import { useMemo, type MouseEvent, type ReactNode } from "react";
import {
  Ban,
  CircleDashed,
  Copy,
  Expand,
  LoaderCircle,
  Scissors,
  TriangleAlert,
  Undo2,
} from "lucide-react";
import type { PageOcrInfo, Segment } from "@/api/types";
import type { SplitFilter, SplitView } from "@/components/split/types";
import { Thumbnail } from "@/components/ui/Thumbnail";
import { Tooltip } from "@/components/ui/Tooltip";
import { DANGER_COLOR, EXCLUDED_COLOR, segmentColor } from "@/lib/colors";
import type { SplitAnalysis } from "@/lib/split";
import { cn, formatCompactRanges } from "@/lib/utils";

interface PageGridProps {
  documentId: string;
  documents: Segment[];
  analysis: SplitAnalysis;
  pageCount: number;
  imageVersion: string;
  pageOcr: PageOcrInfo;
  view: SplitView;
  filter: SplitFilter;
  selectedPages: Set<number>;
  activePage: number | null;
  onPageClick: (page: number, event: MouseEvent<HTMLButtonElement>) => void;
  onPreview: (page: number) => void;
  onSplit: (documentId: string, page: number) => void;
  onRestore: (page: number) => void;
  onShowAll: () => void;
}

const GRID_CLASS = "grid grid-cols-[repeat(auto-fill,minmax(124px,1fr))] gap-2.5";

export function PageGrid({
  documentId,
  documents,
  analysis,
  pageCount,
  imageVersion,
  pageOcr,
  view,
  filter,
  selectedPages,
  activePage,
  onPageClick,
  onPreview,
  onSplit,
  onRestore,
  onShowAll,
}: PageGridProps) {
  const indexById = useMemo(
    () => new Map(documents.map((document, index) => [document.id, index])),
    [documents],
  );

  const renderCard = (page: number, explicitOwner?: Segment, keySuffix = "") => {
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
    const pageOcrPending = pageOcr.pending_pages.includes(page);
    const pageOcrError = pageOcr.errors[String(page)];

    const splitOwner = explicitOwner ?? (owners.length === 1 ? owners[0] : null);
    const splitPages = splitOwner?.pages ?? [];
    const firstPage = splitPages.length ? Math.min(...splitPages) : 0;
    const lastPage = splitPages.length ? Math.max(...splitPages) : 0;
    const canSplit = Boolean(
      splitOwner &&
      splitPages.includes(page) &&
      page > firstPage &&
      page <= lastPage &&
      (!duplicate || Boolean(explicitOwner)),
    );

    const footerOwner = explicitOwner ?? owners[0];
    const footerTitle = footerOwner?.title?.trim()
      ? footerOwner.title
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

    const borderColor = selected
      ? "#0f766e"
      : conflict || duplicate
        ? DANGER_COLOR
        : missing
          ? "#ded8ca"
          : excluded
            ? EXCLUDED_COLOR
            : color?.border || "#ded8ca";

    const id = view === "source" ? `page-${page}` : `page-${explicitOwner?.id ?? "all"}-${page}`;

    return (
      <div
        key={`${page}${keySuffix}`}
        id={id}
        title={`Page ${page} · ${ownersTitle}`}
        className={cn(
          "group relative scroll-mt-56 rounded-lg border bg-surface p-1.5 shadow-[0_1px_1px_rgb(60_50_30/0.05),0_3px_7px_-4px_rgb(60_50_30/0.18)] transition-[box-shadow,transform,border-color] duration-150 hover:-translate-y-px hover:shadow-[0_2px_3px_rgb(60_50_30/0.06),0_10px_18px_-10px_rgb(60_50_30/0.3)]",
          selected && "ring-2 ring-accent ring-offset-2 ring-offset-paper",
          isActive && !selected && "ring-2 ring-[#b45309] ring-offset-2 ring-offset-paper",
          duplicate && !selected && "bg-[#fffaf8]",
        )}
        style={{ borderColor }}
      >
        <button
          type="button"
          aria-pressed={selected}
          aria-label={`Page ${page}, ${ownersTitle}${excluded ? ", excluded" : ""}${duplicate ? ", in multiple documents" : ""}`}
          onClick={(event) => onPageClick(page, event)}
          onDoubleClick={() => onPreview(page)}
          className="block w-full rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <div className="relative aspect-[8.5/11] overflow-hidden rounded-[4px] border border-[#e6e0d4] bg-[#f3efe5]">
            <Thumbnail
              documentId={documentId}
              page={page}
              version={imageVersion}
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

            <span className="absolute left-1.5 top-1.5 inline-flex min-w-6 items-center justify-center rounded-[3px] border border-[#2d3631]/20 bg-[#25302b]/88 px-1.5 py-0.5 text-[9.5px] font-semibold tabular-nums text-[#faf7ee] shadow-sm backdrop-blur-[1px]">
              {page}
            </span>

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
                "min-w-0 flex-1 truncate text-[9.5px] font-medium leading-4",
                missing || excluded ? "text-ink-faint" : "text-ink-soft",
              )}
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

        <div className="absolute right-1.5 top-1.5 flex gap-1 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100">
          <Tooltip content="Preview page">
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onPreview(page);
              }}
              aria-label={`Preview page ${page}`}
              className="grid size-6 place-items-center rounded border border-[#d4ccbc] bg-surface/95 text-ink-soft shadow-sm backdrop-blur-[2px] transition-colors hover:bg-surface hover:text-ink"
            >
              <Expand className="size-3" />
            </button>
          </Tooltip>
          {canSplit && splitOwner ? (
            <Tooltip content="Split here — start a new document">
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onSplit(splitOwner.id, page);
                }}
                aria-label={`Split document at page ${page}`}
                className="grid size-6 place-items-center rounded border border-[#d4ccbc] bg-surface/95 text-ink-soft shadow-sm backdrop-blur-[2px] transition-colors hover:bg-surface hover:text-accent"
              >
                <Scissors className="size-3" />
              </button>
            </Tooltip>
          ) : null}
          {excluded ? (
            <Tooltip content="Restore page">
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onRestore(page);
                }}
                aria-label={`Restore page ${page}`}
                className="grid size-6 place-items-center rounded border border-[#d4ccbc] bg-surface/95 text-ink-soft shadow-sm backdrop-blur-[2px] transition-colors hover:bg-surface hover:text-accent"
              >
                <Undo2 className="size-3" />
              </button>
            </Tooltip>
          ) : null}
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
    </div>
  );

  if (view === "source") {
    const pages = resolveSourcePages(filter, documents, analysis, pageCount);
    return (
      <div className={GRID_CLASS}>
        {pages.length
          ? pages.map((page) => renderCard(page))
          : emptyFilter(
              filter.kind === "document" ? "This document has no pages" : "Nothing in this filter",
              filter.kind === "document"
                ? "Select pages in another view, then assign them to this subdocument."
                : "Every page already has a home in this category.",
            )}
      </div>
    );
  }

  const section = (
    key: string,
    title: string,
    pages: number[],
    options: {
      index?: number;
      emptyCopy?: string;
      excluded?: boolean;
      owner?: Segment;
      warning?: boolean;
    } = {},
  ) => {
    const color = options.index != null ? segmentColor(options.index) : null;
    return (
      <section key={key} className="min-w-0">
        <div className="mb-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-line-soft pb-1.5">
          {color ? (
            <span
              className="grid size-5 place-items-center rounded text-[9px] font-bold text-white"
              style={{ backgroundColor: color.solid }}
            >
              {(options.index ?? 0) + 1}
            </span>
          ) : options.excluded ? (
            <span className="grid size-5 place-items-center rounded border border-[#cfc7b7] bg-[#e6e0d4] text-[#7f7665]">
              <Ban className="size-3" />
            </span>
          ) : (
            <span className="grid size-5 place-items-center rounded border border-[#e5c5c0] bg-danger-soft text-danger">
              <TriangleAlert className="size-3" />
            </span>
          )}
          <h3 className="text-[12px] font-semibold text-ink">{title}</h3>
          <span className="rounded-full border border-line bg-surface px-1.5 py-0.5 text-[9.5px] tabular-nums text-ink-soft">
            {pages.length} {pages.length === 1 ? "page" : "pages"}
          </span>
          {pages.length ? (
            <span
              className="truncate text-[9.5px] tabular-nums text-ink-faint"
              title={formatCompactRanges(pages, 20)}
            >
              {formatCompactRanges(pages, 6)}
            </span>
          ) : null}
          {options.warning ? (
            <span className="ml-auto rounded-full border border-[#e6c796] bg-warn-soft px-2 py-0.5 text-[9px] font-medium text-[#87500a]">
              Needs attention
            </span>
          ) : null}
        </div>
        {pages.length ? (
          <div className={GRID_CLASS}>
            {pages.map((page) =>
              renderCard(page, options.owner, options.owner ? `-${options.owner.id}` : ""),
            )}
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-[#d8cfbd] bg-surface-muted px-4 py-5 text-[11px] leading-5 text-ink-faint">
            {options.emptyCopy ?? "No pages in this section."}
          </div>
        )}
      </section>
    );
  };

  if (filter.kind === "missing" || filter.kind === "duplicates" || filter.kind === "excluded") {
    const pages =
      filter.kind === "missing"
        ? analysis.missingPages
        : filter.kind === "duplicates"
          ? analysis.duplicatePages
          : [...analysis.excludedSet].sort((a, b) => a - b);
    return (
      <div className="space-y-5">
        {section(
          filter.kind,
          filter.kind === "missing"
            ? "Missing pages"
            : filter.kind === "duplicates"
              ? "Duplicate pages"
              : "Excluded pages",
          pages,
          {
            emptyCopy:
              filter.kind === "missing"
                ? "Every page is assigned or excluded."
                : filter.kind === "duplicates"
                  ? "No page belongs to more than one document."
                  : "No pages are excluded.",
            excluded: filter.kind === "excluded",
            warning: filter.kind !== "excluded",
          },
        )}
      </div>
    );
  }

  const visibleDocuments =
    filter.kind === "document"
      ? documents.filter((document) => document.id === filter.documentId)
      : documents;
  const excludedPages = [...analysis.excludedSet].sort((a, b) => a - b);

  return (
    <div className="space-y-6">
      {visibleDocuments.map((document) => {
        const index = indexById.get(document.id) ?? 0;
        const pages = analysis.pagesForDocument.get(document.id) ?? [];
        return section(document.id, document.title || `Document ${index + 1}`, pages, {
          index,
          owner: document,
          emptyCopy:
            "No pages assigned yet. Switch to source order, select pages, then assign them to this subdocument.",
        });
      })}

      {filter.kind === "all" && !documents.length ? (
        <div className="rounded-xl border border-dashed border-[#d8cfbd] bg-surface-muted px-6 py-8 text-center text-[11px] leading-5 text-ink-faint">
          No subdocuments have been created. Add one in the sidebar to start grouping pages.
        </div>
      ) : null}

      {filter.kind === "all" && analysis.missingPages.length
        ? section("missing", "Missing pages", analysis.missingPages, {
            warning: true,
            emptyCopy: "Every page is assigned or excluded.",
          })
        : null}

      {filter.kind === "all" && analysis.conflictingPages.length
        ? section("conflicts", "Conflicting pages", analysis.conflictingPages, {
            warning: true,
            emptyCopy: "No page is both assigned and excluded.",
          })
        : null}

      {filter.kind === "all"
        ? section("excluded", "Excluded pages", excludedPages, {
            excluded: true,
            emptyCopy:
              "No pages are excluded. Excluded pages are deliberately omitted from the exported ZIP.",
          })
        : null}
    </div>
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
