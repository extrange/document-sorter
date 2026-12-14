import type { ReactNode } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Ban,
  CheckCircle2,
  Download,
  FileArchive,
  FileText,
  Layers3,
  Lock,
  Pencil,
  RefreshCw,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import {
  exportZipUrl,
  getErrorMessage,
  ocrPdfUrl,
  segmentPdfUrl,
  splitYamlUrl,
} from "@/api/client";
import { useDocument } from "@/api/hooks";
import { OcrStatusBadge } from "@/components/library/OcrStatusBadge";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { buttonStyles } from "@/components/ui/buttonStyles";
import { ErrorState, LockedState } from "@/components/ui/StatePanels";
import { Skeleton } from "@/components/ui/Skeleton";
import { Thumbnail } from "@/components/ui/Thumbnail";
import { segmentColor } from "@/lib/colors";
import { cn, formatBytes, formatCompactRanges, formatDate, pluralize } from "@/lib/utils";

export function ReviewPage() {
  const { id = "" } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const query = useDocument(id);
  const doc = query.data;

  if (query.isError) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <ErrorState
          title="Could not load the review"
          message={getErrorMessage(query.error)}
          onRetry={() => void query.refetch()}
        />
      </div>
    );
  }

  if (!doc) {
    return <ReviewSkeleton />;
  }

  if (doc.ocr.status !== "done") {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <LockedState
          title="OCR is required before review"
          description="Review compares the split against the OCR output and packages the searchable PDF. Finish OCR first, then return here to export."
          action={
            <>
              <OcrStatusBadge ocr={doc.ocr} showProgress />
              <Button variant="primary" onClick={() => navigate(`/documents/${id}/ocr`)}>
                Go to OCR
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

  const { validation, split } = doc;
  const zipReady = validation.can_export && doc.ocr_pdf_available;
  const documentCount = split.documents.length;
  const firstDuplicate = validation.duplicate_pages[0];

  return (
    <div className="mx-auto w-full max-w-[1280px] px-4 py-7 sm:px-6 lg:py-9">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-ink-faint">
            Step 4 of 4 · Review
          </p>
          <h2 className="mt-1 font-display text-[30px] font-semibold leading-tight text-ink">
            Review coverage & export
          </h2>
          <p className="mt-1 max-w-2xl text-[12.5px] leading-5 text-ink-soft">
            Check that every page has a home. The ZIP contains one PDF per subdocument plus a
            manifest describing the split.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void query.refetch()}
            disabled={query.isFetching}
          >
            <RefreshCw className={cn("size-3.5", query.isFetching && "animate-spin")} />
            Refresh
          </Button>
          <Button variant="ghost" size="sm" onClick={() => navigate(`/documents/${id}/split`)}>
            <ArrowLeft className="size-3.5" />
            Back to split
          </Button>
        </div>
      </div>

      <div
        className={cn(
          "relative overflow-hidden rounded-2xl border px-5 py-5 shadow-card sm:px-6",
          zipReady
            ? "border-[#b9d9cf] bg-[linear-gradient(120deg,#f3faf7_0%,#eaf5f0_100%)]"
            : "border-[#e7c99b] bg-[linear-gradient(120deg,#fdf8ec_0%,#fbf2df_100%)]",
        )}
      >
        <div className="flex flex-wrap items-start gap-4">
          <span
            className={cn(
              "grid size-12 shrink-0 place-items-center rounded-xl border bg-surface shadow-card",
              zipReady ? "border-[#a8d8cf] text-accent" : "border-[#e3c48f] text-warn",
            )}
          >
            {zipReady ? <ShieldCheck className="size-6" /> : <AlertTriangle className="size-6" />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-[24px] font-semibold leading-tight text-ink">
                {zipReady ? "Ready to export" : "The split needs attention"}
              </h3>
              <Badge tone={zipReady ? "accent" : "warn"}>
                {zipReady
                  ? "Coverage complete"
                  : `${validation.issues.length} ${pluralize(validation.issues.length, "issue")}`}
              </Badge>
            </div>
            <p className="mt-1.5 max-w-2xl text-[12px] leading-5 text-ink-soft">
              {zipReady
                ? `Every page is assigned to exactly one of ${documentCount} subdocuments or explicitly excluded. ${documentCount} PDF${documentCount === 1 ? "" : "s"} + manifest.yaml are ready.`
                : "ZIP export stays disabled until missing pages, duplicates, conflicts, and empty subdocuments are resolved. Excluded pages are allowed."}
            </p>
            {!zipReady ? (
              <div className="mt-3 grid gap-x-6 gap-y-1.5 text-[11px] leading-5 text-[#745533] sm:grid-cols-2">
                {validation.issues.map((issue) => (
                  <p key={issue} className="flex gap-1.5">
                    <span
                      className="mt-2 size-1 shrink-0 rounded-full bg-[#b98a48]"
                      aria-hidden="true"
                    />
                    {issue}
                  </p>
                ))}
              </div>
            ) : null}
            {!doc.ocr_pdf_available ? (
              <p className="mt-2 flex items-center gap-1.5 text-[11px] font-medium text-warn">
                <AlertTriangle className="size-3.5" />
                The OCR PDF is missing, so downloads are unavailable even though the split is valid.
              </p>
            ) : null}
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {zipReady ? (
              <a
                href={exportZipUrl(doc.id)}
                className={buttonStyles({ variant: "primary", size: "lg" })}
              >
                <FileArchive className="size-4" />
                Download ZIP
              </a>
            ) : (
              <Button
                variant="primary"
                size="lg"
                disabled
                title="Resolve the coverage issues to export"
              >
                <Lock className="size-4" />
                Download ZIP
              </Button>
            )}
            <Button
              variant="secondary"
              size="lg"
              onClick={() => navigate(`/documents/${id}/split`)}
            >
              <Pencil className="size-4" />
              Edit split
            </Button>
          </div>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        <SummaryCard
          label="Documents"
          value={documentCount}
          icon={<Layers3 className="size-3.5" />}
          tone="neutral"
          note={documentCount === 1 ? "one output PDF" : "output PDFs"}
        />
        <SummaryCard
          label="Assigned"
          value={validation.assigned_count}
          icon={<CheckCircle2 className="size-3.5" />}
          tone="accent"
          note="in a document"
        />
        <SummaryCard
          label="Excluded"
          value={validation.excluded_count}
          icon={<Ban className="size-3.5" />}
          tone="muted"
          note="omitted on purpose"
        />
        <SummaryCard
          label="Missing"
          value={validation.unassigned_pages.length}
          icon={<TriangleAlert className="size-3.5" />}
          tone={validation.unassigned_pages.length ? "warn" : "neutral"}
          note="unassigned"
        />
        <SummaryCard
          label="Duplicates"
          value={validation.duplicate_pages.length}
          icon={<FileText className="size-3.5" />}
          tone={validation.duplicate_pages.length ? "danger" : "neutral"}
          note="in multiple docs"
        />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_328px]">
        <div className="min-w-0 space-y-5">
          <section className="overflow-hidden rounded-xl border border-line bg-surface shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-soft bg-[#f9f6ed] px-4 py-3">
              <div>
                <h3 className="text-[12px] font-semibold text-ink">Subdocuments</h3>
                <p className="mt-0.5 text-[10.5px] text-ink-faint">
                  {documentCount} ordered output {pluralize(documentCount, "document")}
                </p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => navigate(`/documents/${id}/split`)}>
                <Pencil className="size-3.5" />
                Edit titles & pages
              </Button>
            </div>

            {documentCount ? (
              <div className="divide-y divide-line-soft">
                {split.documents.map((segment, index) => {
                  const color = segmentColor(index);
                  const pages = [...segment.pages].sort((a, b) => a - b);
                  const empty = pages.length === 0;
                  const canDownload = !empty && doc.ocr_pdf_available;
                  return (
                    <div
                      key={segment.id}
                      onClick={() => navigate(`/documents/${id}/split`)}
                      className="flex cursor-pointer flex-wrap items-center gap-3 px-4 py-3 transition-colors hover:bg-[#fcfaf4] sm:flex-nowrap"
                    >
                      <span
                        className="grid size-7 shrink-0 place-items-center rounded-md text-[10px] font-bold text-white shadow-[0_1px_2px_rgb(60_50_30/0.2)]"
                        style={{ backgroundColor: color.solid }}
                      >
                        {index + 1}
                      </span>
                      {pages.length ? (
                        <Thumbnail
                          documentId={doc.id}
                          page={pages[0]}
                          alt={`${segment.title} first page`}
                          className="page-paper hidden h-[52px] w-[41px] shrink-0 rounded-[2px] border border-[#e2dccf] sm:block"
                        />
                      ) : (
                        <div className="hidden h-[52px] w-[41px] shrink-0 place-items-center rounded-[2px] border border-dashed border-[#d8cfbd] bg-surface-muted text-ink-faint sm:grid">
                          <Ban className="size-4" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              navigate(`/documents/${id}/split`);
                            }}
                            className="truncate text-left text-[12.5px] font-semibold text-ink transition-colors hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                          >
                            {segment.title || `Document ${index + 1}`}
                          </button>
                          {empty ? <Badge tone="warn">Empty</Badge> : null}
                        </div>
                        <p className="mt-0.5 text-[10.5px] tabular-nums text-ink-soft">
                          {pages.length} {pluralize(pages.length, "page")} ·{" "}
                          {empty ? "No pages" : formatCompactRanges(pages, 7)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={(event) => {
                            event.stopPropagation();
                            navigate(`/documents/${id}/split`);
                          }}
                        >
                          <Pencil className="size-3.5" />
                          <span className="hidden sm:inline">Edit</span>
                        </Button>
                        {canDownload ? (
                          <a
                            href={segmentPdfUrl(doc.id, segment.id)}
                            onClick={(event) => event.stopPropagation()}
                            className={buttonStyles({ variant: "secondary", size: "icon-sm" })}
                            title={`Download ${segment.title}.pdf`}
                            aria-label={`Download ${segment.title} PDF`}
                          >
                            <Download className="size-3.5" />
                          </a>
                        ) : (
                          <Button
                            variant="secondary"
                            size="icon-sm"
                            disabled
                            aria-label="PDF unavailable"
                            title={empty ? "This subdocument has no pages" : "OCR PDF unavailable"}
                          >
                            <Download className="size-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="px-6 py-10 text-center">
                <p className="text-[12px] font-semibold text-ink">No subdocuments defined</p>
                <p className="mt-1 text-[11px] text-ink-soft">
                  Go back to the split workspace and create at least one document.
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  className="mt-3"
                  onClick={() => navigate(`/documents/${id}/split`)}
                >
                  Open split workspace
                </Button>
              </div>
            )}
          </section>

          {!zipReady ? (
            <section className="rounded-xl border border-line bg-surface p-4 shadow-card">
              <div className="flex items-start gap-2.5">
                <span className="grid size-8 shrink-0 place-items-center rounded-full border border-[#e4c795] bg-warn-soft text-warn">
                  <TriangleAlert className="size-4" />
                </span>
                <div>
                  <h3 className="text-[12px] font-semibold text-ink">What is blocking the ZIP?</h3>
                  <p className="mt-1 text-[11px] leading-5 text-ink-soft">
                    ZIP export requires at least one subdocument, every page assigned or excluded,
                    no page in two documents, no page both assigned and excluded, and no empty
                    subdocuments.
                  </p>
                  <div className="mt-2.5 grid gap-2 text-[10.5px] leading-4 sm:grid-cols-2">
                    {validation.missing_ranges.length ? (
                      <p>
                        <span className="font-semibold text-[#745533]">Missing ranges:</span>{" "}
                        {validation.missing_ranges.join(", ")}
                      </p>
                    ) : null}
                    {firstDuplicate ? (
                      <p>
                        <span className="font-semibold text-danger">First duplicate:</span> page{" "}
                        {firstDuplicate.page} in {firstDuplicate.titles.join(", ")}
                      </p>
                    ) : null}
                    {validation.conflicting_pages.length ? (
                      <p>
                        <span className="font-semibold text-danger">Conflicts:</span> pages{" "}
                        {formatCompactRanges(validation.conflicting_pages, 8)}
                      </p>
                    ) : null}
                    {validation.empty_document_ids.length ? (
                      <p>
                        <span className="font-semibold text-[#745533]">Empty documents:</span>{" "}
                        {validation.empty_document_ids.length}
                      </p>
                    ) : null}
                  </div>
                  <Button
                    variant="warm"
                    size="sm"
                    className="mt-3"
                    onClick={() => navigate(`/documents/${id}/split`)}
                  >
                    Resolve in split workspace
                    <ArrowRight className="size-3.5" />
                  </Button>
                </div>
              </div>
            </section>
          ) : null}
        </div>

        <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
          <section className="rounded-xl border border-line bg-surface p-4 shadow-card">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">
              Export
            </p>
            <h3 className="mt-1 font-display text-xl text-ink">Download package</h3>
            <p className="mt-1 text-[11px] leading-5 text-ink-soft">
              The ZIP is generated from the OCR PDF so every output PDF keeps its searchable text
              layer.
            </p>
            <div className="mt-3 space-y-2">
              {zipReady ? (
                <a
                  href={exportZipUrl(doc.id)}
                  className={buttonStyles({
                    variant: "primary",
                    className: "w-full justify-start",
                  })}
                >
                  <FileArchive className="size-4" />
                  Download ZIP
                </a>
              ) : (
                <Button variant="primary" className="w-full justify-start" disabled>
                  <Lock className="size-4" />
                  ZIP blocked by issues
                </Button>
              )}
              <a
                href={splitYamlUrl(doc.id)}
                className={buttonStyles({
                  variant: "secondary",
                  className: "w-full justify-start",
                })}
              >
                <FileText className="size-4" />
                Download YAML
              </a>
              {doc.ocr.can_download ? (
                <a
                  href={ocrPdfUrl(doc.id)}
                  className={buttonStyles({
                    variant: "secondary",
                    className: "w-full justify-start",
                  })}
                >
                  <Download className="size-4" />
                  Download OCR PDF
                </a>
              ) : (
                <Button variant="secondary" className="w-full justify-start" disabled>
                  <Download className="size-4" />
                  OCR PDF unavailable
                </Button>
              )}
            </div>
            <p className="mt-3 border-t border-line-soft pt-2.5 text-[10px] leading-4 text-ink-faint">
              {doc.ocr.can_download
                ? `Source PDF ${formatBytes(doc.size_bytes)} · ${doc.page_count.toLocaleString()} pages`
                : "The OCR PDF is not ready to download."}
            </p>
          </section>

          <section className="rounded-xl border border-line bg-surface p-4 shadow-card">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">
                Excluded pages
              </p>
              <Badge tone={validation.excluded_count ? "neutral" : "outline"}>
                {validation.excluded_count}
              </Badge>
            </div>
            {validation.excluded_count ? (
              <>
                <p className="mt-2.5 rounded-md border border-line-soft bg-surface-muted px-2.5 py-2 text-[10.5px] leading-4 tabular-nums text-ink-soft">
                  {validation.excluded_ranges.join(", ") || "—"}
                </p>
                <p className="mt-2 text-[10px] leading-4 text-ink-faint">
                  These pages are deliberately omitted from every output PDF and the ZIP. They are
                  still listed in the manifest as excluded.
                </p>
              </>
            ) : (
              <p className="mt-2 text-[10.5px] leading-4 text-ink-soft">
                No pages are excluded. Every page is part of a subdocument.
              </p>
            )}
          </section>

          <section className="rounded-xl border border-line bg-surface p-4 shadow-card">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">
              ZIP contents
            </p>
            <ul className="mt-2.5 space-y-2 text-[10.5px] leading-4 text-ink-soft">
              <li className="flex gap-2">
                <span className="mt-0.5 grid size-4 shrink-0 place-items-center rounded border border-line bg-surface-muted text-[8px] font-semibold text-ink-faint">
                  {documentCount}
                </span>
                <span>
                  Ordered PDFs named <span className="font-mono text-[9.5px]">001 - Title.pdf</span>
                  , starting with the first subdocument.
                </span>
              </li>
              <li className="flex gap-2">
                <span className="mt-0.5 grid size-4 shrink-0 place-items-center rounded border border-line bg-surface-muted text-[8px] font-semibold text-ink-faint">
                  Y
                </span>
                <span>
                  <span className="font-mono text-[9.5px]">manifest.yaml</span> with source
                  filename, page count, excluded ranges, and each document’s file, title, and pages.
                </span>
              </li>
            </ul>
            <div className="mt-3 border-t border-line-soft pt-2.5 text-[10px] leading-4 text-ink-faint">
              Source: <span className="break-all text-ink-soft">{doc.filename}</span>
              <br />
              {doc.page_count.toLocaleString()} pages · added {formatDate(doc.created_at)}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}

function SummaryCard({
  label,
  value,
  note,
  icon,
  tone,
}: {
  label: string;
  value: number;
  note: string;
  icon: ReactNode;
  tone: "neutral" | "accent" | "muted" | "warn" | "danger";
}) {
  const toneClass = {
    neutral: "border-line bg-surface text-ink",
    accent: "border-[#b9d9cf] bg-[#f3faf7] text-[#0a625a]",
    muted: "border-[#d5cdbd] bg-[#f5f1e7] text-ink-soft",
    warn: "border-[#e6c796] bg-[#fdf7ea] text-[#87500a]",
    danger: "border-[#efc8c3] bg-[#fdf4f2] text-danger",
  }[tone];

  return (
    <div
      className={cn(
        "rounded-xl border px-3.5 py-3 shadow-[0_1px_1px_rgb(60_50_30/0.03)]",
        toneClass,
      )}
    >
      <div className="flex items-center gap-1.5 opacity-80">
        {icon}
        <span className="text-[9.5px] font-semibold uppercase tracking-[0.12em]">{label}</span>
      </div>
      <p className="mt-1 font-display text-[28px] font-semibold leading-none tabular-nums">
        {value.toLocaleString()}
      </p>
      <p className="mt-1 text-[9.5px] opacity-70">{note}</p>
    </div>
  );
}

function ReviewSkeleton() {
  return (
    <div className="mx-auto w-full max-w-[1280px] px-4 py-8 sm:px-6">
      <Skeleton className="h-4 w-32" />
      <Skeleton className="mt-2 h-8 w-72 max-w-full" />
      <Skeleton className="mt-5 h-36 w-full rounded-2xl" />
      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        {[0, 1, 2, 3, 4].map((item) => (
          <Skeleton key={item} className="h-24 rounded-xl" />
        ))}
      </div>
      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_328px]">
        <Skeleton className="h-80 rounded-xl" />
        <div className="space-y-4">
          <Skeleton className="h-48 rounded-xl" />
          <Skeleton className="h-32 rounded-xl" />
        </div>
      </div>
    </div>
  );
}
