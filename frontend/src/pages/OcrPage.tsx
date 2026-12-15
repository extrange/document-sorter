import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock3,
  Cpu,
  Download,
  FileText,
  Gauge,
  HardDrive,
  Layers3,
  LoaderCircle,
  Play,
  RotateCcw,
  RotateCw,
  ScanText,
  Timer,
  X,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { getErrorMessage, ocrPdfUrl } from "@/api/client";
import { useCancelOcr, useDocument, useStartOcr } from "@/api/hooks";
import type { OcrInfo, OcrStatus } from "@/api/types";
import { OcrStatusBadge } from "@/components/library/OcrStatusBadge";
import { isOcrActive, statusLabel } from "@/components/library/ocrStatus";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorState } from "@/components/ui/StatePanels";
import { Tooltip } from "@/components/ui/Tooltip";
import { useNow } from "@/hooks/useNow";
import { deviceKind, deviceLabel } from "@/lib/device";
import {
  cn,
  formatBytes,
  formatDate,
  formatDateTime,
  formatDuration,
  pluralize,
} from "@/lib/utils";

function progressPercent(ocr: OcrInfo): number {
  return Math.max(0, Math.min(100, Math.round(ocr.progress * 100)));
}

function elapsedSeconds(ocr: OcrInfo, now: number): number | null {
  if (ocr.status === "queued") return null;
  if (!ocr.started_at) return null;
  const start = Date.parse(ocr.started_at);
  if (Number.isNaN(start)) return null;
  if (ocr.status === "running") return Math.max(0, (now - start) / 1_000);
  if (ocr.finished_at) {
    const finish = Date.parse(ocr.finished_at);
    if (!Number.isNaN(finish)) return Math.max(0, (finish - start) / 1_000);
  }
  return null;
}

function phaseElapsedSeconds(ocr: OcrInfo, now: number): number | null {
  if (ocr.status !== "running" || !ocr.phase_started_at) return null;
  const start = Date.parse(ocr.phase_started_at);
  if (Number.isNaN(start)) return null;
  return Math.max(0, (now - start) / 1_000);
}

export function OcrPage() {
  const { id = "" } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const query = useDocument(id);
  const startOcr = useStartOcr();
  const cancelOcr = useCancelOcr();
  const [confirmRun, setConfirmRun] = useState(false);
  const [autoStartFailure, setAutoStartFailure] = useState<{
    id: string;
    message: string;
  } | null>(null);
  const autoStartRef = useRef<string | null>(null);
  const previousOcrStatusRef = useRef<{ id: string; status: OcrStatus } | null>(null);
  const document = query.data;
  const ocr = document?.ocr;
  const active = ocr ? isOcrActive(ocr.status) : false;
  const now = useNow(active);
  const [confirmRestart, setConfirmRestart] = useState(false);
  const autoStartError = autoStartFailure?.id === id ? autoStartFailure.message : null;

  useEffect(() => {
    if (!document || !ocr || ocr.status !== "not_started") return;
    if (autoStartRef.current === document.id || autoStartFailure?.id === document.id) return;
    autoStartRef.current = document.id;
    startOcr.mutate(
      { id: document.id, force: false },
      {
        onError: (error) =>
          setAutoStartFailure({ id: document.id, message: getErrorMessage(error) }),
      },
    );
  }, [document, ocr, startOcr, autoStartFailure]);

  // Advance to the splitter as soon as OCR finishes while this page is open.
  // Landing on an already-finished document stays put, so the download and
  // re-run actions on the finished state remain reachable; a re-run started
  // from here transitions queued/running -> done and advances too.
  useEffect(() => {
    if (!document || !ocr) return;
    const previous = previousOcrStatusRef.current;
    previousOcrStatusRef.current = { id: document.id, status: ocr.status };
    if (previous?.id === document.id && previous.status !== "done" && ocr.status === "done") {
      navigate(`/documents/${document.id}/split`, { replace: true });
    }
  }, [document, ocr, navigate]);

  if (query.isError) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <ErrorState
          title="Could not load OCR status"
          message={getErrorMessage(query.error)}
          onRetry={() => void query.refetch()}
        />
      </div>
    );
  }

  if (!document || !ocr) {
    return (
      <div className="mx-auto flex max-w-3xl items-center gap-3 px-6 py-16 text-ink-faint">
        <LoaderCircle className="size-4 animate-spin" />
        <span className="text-sm">Loading OCR details…</span>
      </div>
    );
  }

  const percent = progressPercent(ocr);
  const elapsed = elapsedSeconds(ocr, now);
  const phaseElapsed = phaseElapsedSeconds(ocr, now);
  const orientation = ocr.phase === "orientation";
  const preparing = ocr.phase === "preparing";
  const finalizing = ocr.phase === "finalizing";
  const phaseLabel = orientation
    ? "Orientation"
    : preparing
      ? "Preparing"
      : finalizing
        ? "Finishing"
        : "OCR";
  const phaseDone = orientation || preparing || finalizing ? ocr.phase_done : ocr.pages_done;
  const phaseTotal = orientation
    ? ocr.phase_total
    : finalizing || preparing
      ? ocr.phase_total
      : ocr.pages_to_ocr;
  const currentPage =
    ocr.status === "running" && phaseTotal > 0
      ? Math.min(phaseTotal, Math.max(1, ocr.pages_done + 1))
      : ocr.pages_done;
  const remaining = Math.max(0, phaseTotal - phaseDone);
  const rate = phaseDone > 0 ? (phaseElapsed ?? 0) / phaseDone : 0;
  const eta =
    ocr.status === "running" && !finalizing && !preparing && rate > 0 ? rate * remaining : null;
  const skippedSummary =
    ocr.pages_skipped > 0 ? ` · ${ocr.pages_skipped.toLocaleString()} kept as-is` : "";
  const phaseSummary =
    ocr.status === "queued"
      ? "Waiting for the worker to pick up this job"
      : preparing
        ? "Checking the PDF and its existing text"
        : orientation
          ? `${phaseDone.toLocaleString()} of ${phaseTotal.toLocaleString()} pages checked${skippedSummary}`
          : finalizing
            ? "Writing the searchable text layer into the PDF"
            : `Scanned page ${currentPage.toLocaleString()} of ${Math.max(phaseTotal, 1).toLocaleString()} · ${ocr.pages_done.toLocaleString()} completed${skippedSummary}`;
  const etaText =
    ocr.status === "queued"
      ? "Waiting"
      : preparing
        ? "Preparing"
        : finalizing
          ? "Finishing"
          : eta != null
            ? `~${formatDuration(eta)}`
            : "Estimating";
  const canDownload = ocr.can_download && document.ocr_pdf_available;
  const busy = startOcr.isPending || cancelOcr.isPending;
  const device = deviceKind(ocr.device);
  const deviceName = deviceLabel(ocr.device);
  const DeviceIcon = device === "gpu" ? Zap : Cpu;

  const start = (force: boolean) => {
    startOcr.mutate(
      { id: document.id, force },
      {
        onSuccess: () => {
          setConfirmRestart(false);
          setConfirmRun(false);
          setAutoStartFailure(null);
        },
        onError: (error) => {
          toast.error("Could not start OCR", { description: getErrorMessage(error) });
          setConfirmRestart(false);
          setConfirmRun(false);
        },
      },
    );
  };

  const cancel = () => {
    cancelOcr.mutate(
      { id: document.id },
      {
        onSuccess: () => toast.message("Cancelling OCR after the current page"),
        onError: (error) =>
          toast.error("Could not cancel OCR", { description: getErrorMessage(error) }),
      },
    );
  };

  const statusIcon = {
    not_started: <ScanText className="size-5" />,
    queued: <Clock3 className="size-5" />,
    running: <LoaderCircle className="size-5 animate-spin" />,
    done: <CheckCircle2 className="size-5" />,
    failed: <AlertTriangle className="size-5" />,
    cancelled: <X className="size-5" />,
  }[ocr.status];

  return (
    <div className="mx-auto w-full max-w-[1240px] px-4 py-7 sm:px-6 lg:py-9">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-ink-faint">
            Step 2 of 4 · OCR
          </p>
          <h2 className="mt-1 font-display text-[28px] font-semibold leading-tight text-ink">
            Add a searchable text layer
          </h2>
          <p className="mt-1 max-w-2xl text-[12.5px] leading-5 text-ink-soft">
            PP-OCRv6 medium reads {document.page_count.toLocaleString()}{" "}
            {pluralize(document.page_count, "page")} on this machine. Pages that already contain
            visible text are kept as-is; sideways or upside-down scans are turned upright in a
            working copy. The original is untouched.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <OcrStatusBadge ocr={ocr} showProgress />
          {active ? (
            <span className="inline-flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.12em] text-ink-faint">
              <span className="size-1.5 animate-pulse rounded-full bg-accent" />
              Live
            </span>
          ) : null}
        </div>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
          <div
            className={cn(
              "flex items-center gap-3 border-b px-5 py-4 sm:px-6",
              ocr.status === "done" && "border-[#c8e0d9] bg-[#f0f8f4]",
              ocr.status === "failed" && "border-[#efc8c3] bg-[#fdf1ef]",
              ocr.status === "cancelled" && "border-[#ead7ba] bg-[#fcf6ea]",
              (ocr.status === "running" || ocr.status === "queued") &&
                "border-[#c7dbe6] bg-[#f1f7fa]",
              ocr.status === "not_started" && "border-line-soft bg-surface-muted",
            )}
          >
            <span
              className={cn(
                "grid size-9 place-items-center rounded-full border bg-surface shadow-[0_1px_2px_rgb(60_50_30/0.05)]",
                ocr.status === "done" && "border-[#b5d9cf] text-accent",
                ocr.status === "failed" && "border-[#e8b6b0] text-danger",
                ocr.status === "cancelled" && "border-[#e3c89d] text-warn",
                (ocr.status === "running" || ocr.status === "queued") &&
                  "border-[#b7d2df] text-info",
                ocr.status === "not_started" && "border-line text-ink-soft",
              )}
            >
              {statusIcon}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold text-ink">
                {ocr.status === "not_started" && "Ready to OCR"}
                {ocr.status === "queued" && "Waiting for the OCR worker"}
                {ocr.status === "running" &&
                  (orientation
                    ? "Checking page orientation"
                    : preparing
                      ? "Preparing pages"
                      : finalizing
                        ? "Applying the searchable text layer"
                        : `Reading scanned page ${currentPage.toLocaleString()} of ${Math.max(phaseTotal, 1).toLocaleString()}`)}
                {ocr.status === "done" && "OCR complete"}
                {ocr.status === "failed" && "OCR stopped with an error"}
                {ocr.status === "cancelled" && "OCR was cancelled"}
              </p>
              <p className="mt-0.5 truncate text-[11px] text-ink-soft">
                {ocr.status === "done"
                  ? ocr.pages_skipped > 0
                    ? `Searchable PDF ready · ${ocr.pages_to_ocr.toLocaleString()} scanned · ${ocr.pages_skipped.toLocaleString()} kept as-is`
                    : `Searchable layer applied to all ${ocr.page_count.toLocaleString()} pages`
                  : ocr.status === "failed"
                    ? "The error is shown below"
                    : ocr.message || statusLabel(ocr.status)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge
                tone={device === "gpu" ? "accent" : "outline"}
                className="hidden sm:inline-flex"
              >
                <DeviceIcon className="size-3" />
                {deviceName}
              </Badge>
              <Badge tone="outline" className="hidden sm:inline-flex">
                {ocr.engine}
              </Badge>
            </div>
          </div>

          <div className="p-5 sm:p-6">
            {ocr.status === "not_started" ? (
              <div className="flex flex-wrap items-center gap-4">
                <span
                  className={cn(
                    "grid size-12 shrink-0 place-items-center rounded-full border",
                    autoStartError
                      ? "border-[#e8b6b0] bg-danger-soft text-danger"
                      : "border-line bg-surface-muted text-ink-soft",
                  )}
                >
                  {autoStartError ? (
                    <AlertTriangle className="size-5" />
                  ) : (
                    <LoaderCircle className="size-5 animate-spin" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="font-display text-[22px] leading-tight text-ink">
                    {autoStartError ? "OCR did not start" : "Starting OCR…"}
                  </h3>
                  <p className="mt-1 max-w-xl text-[12.5px] leading-5 text-ink-soft">
                    {autoStartError ??
                      `The worker is picking up ${document.page_count.toLocaleString()} ${pluralize(document.page_count, "page")} automatically. You can leave this page.`}
                  </p>
                </div>
                {autoStartError ? (
                  <Button variant="primary" onClick={() => start(false)} disabled={busy}>
                    <Play className="size-4" />
                    {startOcr.isPending ? "Starting…" : "Retry OCR"}
                  </Button>
                ) : null}
              </div>
            ) : null}

            {ocr.status === "queued" || ocr.status === "running" ? (
              <div>
                <div className="flex flex-wrap items-end justify-between gap-4">
                  <div>
                    {ocr.status === "running" ? (
                      <p
                        className={cn(
                          "text-[9px] font-semibold uppercase tracking-[0.16em]",
                          orientation || preparing ? "text-info" : "text-accent",
                        )}
                      >
                        {phaseLabel}
                      </p>
                    ) : null}
                    <div className="mt-1 flex items-baseline gap-1.5">
                      <span className="font-display text-[54px] font-semibold leading-none tracking-[-0.04em] text-ink tabular-nums">
                        {percent}
                      </span>
                      <span className="font-display text-xl text-ink-soft">%</span>
                    </div>
                    <p className="mt-1.5 text-[12px] text-ink-soft">{phaseSummary}</p>
                  </div>
                  <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-right">
                    <div>
                      <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
                        Elapsed
                      </p>
                      <p className="mt-0.5 text-[13px] font-medium tabular-nums text-ink">
                        {elapsed != null ? formatDuration(elapsed) : "—"}
                      </p>
                    </div>
                    <div>
                      <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
                        Rough ETA
                      </p>
                      <p className="mt-0.5 text-[13px] font-medium tabular-nums text-ink">
                        {etaText}
                      </p>
                    </div>
                  </div>
                </div>

                <div
                  className="mt-5 h-2.5 overflow-hidden rounded-full bg-[#e7e1d4] shadow-[inset_0_1px_2px_rgb(60_50_30/0.08)]"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={percent}
                  aria-label={orientation ? "Orientation progress" : "OCR progress"}
                >
                  <div
                    className={cn(
                      "h-full rounded-full transition-[width] duration-700 ease-out",
                      ocr.cancel_requested
                        ? "bg-warn"
                        : orientation || preparing
                          ? "bg-info"
                          : "bg-accent",
                    )}
                    style={{ width: `${Math.max(percent, active ? 1 : 0)}%` }}
                  />
                </div>

                <p className="mt-3 rounded-lg border border-line-soft bg-surface-muted px-3.5 py-2.5 text-[11.5px] leading-5 text-ink-soft">
                  {ocr.cancel_requested
                    ? "Cancellation requested. The current page will finish before OCR stops."
                    : ocr.message ||
                      (ocr.status === "queued"
                        ? "The worker processes one document at a time."
                        : "Recognizing text and placing it on the searchable layer.")}
                </p>

                <div className="mt-5 flex flex-wrap items-center gap-2.5">
                  <Button variant="danger" onClick={cancel} disabled={busy || ocr.cancel_requested}>
                    <X className="size-4" />
                    {ocr.cancel_requested
                      ? "Cancelling…"
                      : cancelOcr.isPending
                        ? "Requesting…"
                        : "Cancel OCR"}
                  </Button>
                  <p className="text-[11px] text-ink-faint">
                    Completed pages are cached, so a later retry can resume.
                  </p>
                </div>
              </div>
            ) : null}

            {ocr.status === "done" ? (
              <div>
                <div className="flex items-start gap-3 rounded-xl border border-[#c8e0d9] bg-[#f4faf7] p-4">
                  <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent-soft text-accent">
                    <Check className="size-5" strokeWidth={2.5} />
                  </span>
                  <div>
                    <h3 className="text-[14px] font-semibold text-ink">Searchable PDF is ready</h3>
                    <p className="mt-0.5 text-[11.5px] leading-5 text-ink-soft">
                      {ocr.pages_to_ocr > 0
                        ? `All ${ocr.pages_to_ocr.toLocaleString()} scanned pages were processed.`
                        : "No pages needed recognition."}
                      {ocr.pages_skipped > 0
                        ? ` ${ocr.pages_skipped.toLocaleString()} pages already had text and were kept as-is.`
                        : ""}{" "}
                      Download the OCR PDF, or continue to split the bundle into subdocuments.
                    </p>
                    <p className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-medium text-accent">
                      <RotateCw className="size-3.5" />
                      {ocr.message?.includes("reoriented")
                        ? ocr.message.replace("OCR complete · ", "")
                        : ocr.pages_skipped === ocr.page_count
                          ? "All pages already had text; orientation and OCR were skipped."
                          : "Orientation checked; no pages needed rotating."}
                    </p>
                  </div>
                </div>

                <div className="mt-5 flex flex-wrap gap-2.5">
                  <Button
                    variant="primary"
                    size="lg"
                    onClick={() => navigate(`/documents/${document.id}/split`)}
                  >
                    Continue to split
                    <ArrowRight className="size-4" />
                  </Button>
                  {canDownload ? (
                    <a href={ocrPdfUrl(document.id)} className="inline-flex">
                      <Button variant="secondary" size="lg">
                        <Download className="size-4" />
                        Download OCR PDF
                      </Button>
                    </a>
                  ) : (
                    <Tooltip content="The OCR PDF is not available yet">
                      <span>
                        <Button variant="secondary" size="lg" disabled>
                          <Download className="size-4" />
                          Download OCR PDF
                        </Button>
                      </span>
                    </Tooltip>
                  )}
                  <Button
                    variant="ghost"
                    size="lg"
                    onClick={() => setConfirmRun(true)}
                    disabled={busy}
                  >
                    <RotateCcw className="size-4" />
                    Re-run OCR
                  </Button>
                </div>

                <div className="mt-5 grid gap-3 border-t border-line-soft pt-4 text-[11px] text-ink-soft sm:grid-cols-2">
                  <div className="flex items-center gap-2">
                    <Timer className="size-3.5 text-ink-faint" />
                    Runtime: {elapsed != null ? formatDuration(elapsed) : "—"}
                  </div>
                  <div className="flex items-center gap-2">
                    <CalendarDays className="size-3.5 text-ink-faint" />
                    Finished: {formatDateTime(ocr.finished_at)}
                  </div>
                </div>
              </div>
            ) : null}

            {ocr.status === "failed" ? (
              <div>
                <div className="rounded-xl border border-[#efc8c3] bg-[#fdf4f2] p-4">
                  <p className="flex items-center gap-2 text-[13px] font-semibold text-danger">
                    <AlertTriangle className="size-4" />
                    OCR could not finish
                  </p>
                  <pre className="mt-2 max-h-44 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-5 text-[#7b2d24]">
                    {ocr.error || ocr.message || "The worker reported an unknown error."}
                  </pre>
                </div>
                <p className="mt-3 text-[11.5px] leading-5 text-ink-soft">
                  Retrying resumes from any cached pages. If the error repeats, start over to clear
                  the partial OCR artifacts.
                </p>
                <div className="mt-4 flex flex-wrap gap-2.5">
                  <Button variant="primary" onClick={() => start(false)} disabled={busy}>
                    <RotateCcw className="size-4" />
                    {startOcr.isPending ? "Retrying…" : "Retry OCR"}
                  </Button>
                  <Button variant="ghost" onClick={() => setConfirmRestart(true)} disabled={busy}>
                    Start over
                  </Button>
                </div>
              </div>
            ) : null}

            {ocr.status === "cancelled" ? (
              <div>
                <div className="rounded-xl border border-[#ead7ba] bg-[#fcf8ef] p-4">
                  <p className="flex items-center gap-2 text-[13px] font-semibold text-[#87500a]">
                    <X className="size-4" />
                    OCR stopped at {ocr.pages_done.toLocaleString()} of{" "}
                    {ocr.page_count.toLocaleString()} pages
                  </p>
                  <p className="mt-1.5 text-[11.5px] leading-5 text-ink-soft">
                    Completed pages are cached. Resume to continue from where the worker stopped.
                  </p>
                </div>
                <div className="mt-4 flex flex-wrap gap-2.5">
                  <Button variant="primary" onClick={() => start(false)} disabled={busy}>
                    <Play className="size-4" />
                    {startOcr.isPending ? "Resuming…" : "Resume OCR"}
                  </Button>
                  <Button variant="ghost" onClick={() => setConfirmRestart(true)} disabled={busy}>
                    Start over
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        </section>

        <aside className="space-y-4">
          <div className="rounded-xl border border-line bg-surface p-4 shadow-card">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">
              Source file
            </p>
            <div className="mt-3 flex items-start gap-2.5">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-line bg-surface-muted text-[#6b766e]">
                <FileText className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="break-words text-[12px] font-semibold leading-5 text-ink">
                  {document.filename}
                </p>
                <p className="mt-0.5 text-[10.5px] text-ink-faint">Original uploaded PDF</p>
              </div>
            </div>
            <dl className="mt-4 space-y-2.5 border-t border-line-soft pt-3.5 text-[11px]">
              <div className="flex items-center justify-between gap-3">
                <dt className="flex items-center gap-1.5 text-ink-soft">
                  <Layers3 className="size-3.5 text-ink-faint" /> Pages
                </dt>
                <dd className="font-medium tabular-nums text-ink">
                  {document.page_count.toLocaleString()}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="flex items-center gap-1.5 text-ink-soft">
                  <HardDrive className="size-3.5 text-ink-faint" /> Size
                </dt>
                <dd className="font-medium text-ink">{formatBytes(document.size_bytes)}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="flex items-center gap-1.5 text-ink-soft">
                  <CalendarDays className="size-3.5 text-ink-faint" /> Added
                </dt>
                <dd className="font-medium text-ink">{formatDate(document.created_at)}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="flex items-center gap-1.5 text-ink-soft">
                  <Gauge className="size-3.5 text-ink-faint" /> Engine
                </dt>
                <dd className="text-right font-medium text-ink">{ocr.engine}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="flex items-center gap-1.5 text-ink-soft">
                  <DeviceIcon className="size-3.5 text-ink-faint" /> Device
                </dt>
                <dd className="font-medium text-ink">{deviceName}</dd>
              </div>
            </dl>
          </div>

          <div className="rounded-xl border border-line bg-surface p-4 shadow-card">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">
              What happens
            </p>
            <ol className="mt-3 space-y-3">
              {[
                "Pages that already contain visible text are kept as-is.",
                "Scanned pages are stripped of their old text layer.",
                "Sideways or upside-down scans are turned upright.",
                "Remaining pages are recognized by PP-OCRv6 medium and assembled.",
              ].map((copy, index) => (
                <li key={copy} className="flex gap-2.5 text-[11px] leading-5 text-ink-soft">
                  <span className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border border-line bg-surface-muted text-[9px] font-semibold text-ink-faint">
                    {index + 1}
                  </span>
                  {copy}
                </li>
              ))}
            </ol>
            <p className="mt-3.5 border-t border-line-soft pt-3 text-[10.5px] leading-4 text-ink-faint">
              The original scan is never changed. Splitting and export only use the OCR PDF.
            </p>
          </div>

          {active ? (
            <div className="rounded-xl border border-[#c7dbe6] bg-[#f1f7fa] p-4">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold text-info">
                <Clock3 className="size-3.5" />
                Safe to leave
              </p>
              <p className="mt-1 text-[10.5px] leading-4 text-ink-soft">
                OCR continues in the backend while you browse elsewhere. This page polls every
                second while the job is active.
              </p>
            </div>
          ) : null}

          <p className="px-1 text-center text-[10px] leading-4 text-ink-faint">
            {document.page_count.toLocaleString()} {pluralize(document.page_count, "page")} · OCR
            status updates live
          </p>
        </aside>
      </div>

      <ConfirmDialog
        open={confirmRun}
        onOpenChange={setConfirmRun}
        title="Re-run OCR from scratch?"
        description="This replaces the current OCR PDF and clears cached page data. The existing split assignments stay in place, but export will use the new OCR layer."
        confirmLabel="Re-run OCR"
        onConfirm={() => start(true)}
        loading={startOcr.isPending}
        tone="primary"
      />

      <ConfirmDialog
        open={confirmRestart}
        onOpenChange={setConfirmRestart}
        title="Start OCR over?"
        description="Cached OCR pages and the current OCR PDF will be cleared before the document is processed again. This is useful if the previous run failed partway."
        confirmLabel="Start over"
        onConfirm={() => start(true)}
        loading={startOcr.isPending}
        tone="primary"
      />
    </div>
  );
}
