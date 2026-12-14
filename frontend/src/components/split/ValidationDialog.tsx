import type { ReactNode } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Ban,
  Check,
  CircleDashed,
  Copy,
  Layers3,
  ShieldCheck,
} from "lucide-react";
import type { Segment } from "@/api/types";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { segmentColor } from "@/lib/colors";
import { pageRuns, type SplitAnalysis } from "@/lib/split";
import { cn, formatRanges } from "@/lib/utils";

interface ValidationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  analysis: SplitAnalysis;
  documents: Segment[];
  onJump: (page: number) => void;
}

export function ValidationDialog({
  open,
  onOpenChange,
  analysis,
  documents,
  onJump,
}: ValidationDialogProps) {
  const indexById = new Map(documents.map((document, index) => [document.id, index]));
  const jump = (page: number) => {
    onOpenChange(false);
    onJump(page);
  };

  const missingRuns = pageRuns(analysis.missingPages);
  const conflictRuns = pageRuns(analysis.conflictingPages);
  const emptyDocuments = documents.filter((document) =>
    analysis.emptyDocumentIds.includes(document.id),
  );

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Coverage check"
      description="Every page must have exactly one home, or be deliberately excluded, before the ZIP can be exported."
      icon={
        <span
          className={cn(
            "grid size-10 place-items-center rounded-full border",
            analysis.canExport
              ? "border-[#a8d8cf] bg-accent-soft text-accent"
              : "border-[#e6c796] bg-warn-soft text-warn",
          )}
        >
          {analysis.canExport ? (
            <ShieldCheck className="size-5" />
          ) : (
            <AlertTriangle className="size-5" />
          )}
        </span>
      }
      className="max-w-2xl"
      footer={
        <>
          {!analysis.canExport && analysis.missingPages.length ? (
            <Button variant="secondary" onClick={() => jump(analysis.missingPages[0])}>
              <ArrowUpRight className="size-4" />
              Go to first missing page
            </Button>
          ) : null}
          <Button variant="primary" onClick={() => onOpenChange(false)}>
            Back to workspace
          </Button>
        </>
      }
    >
      <div className="space-y-5 px-5 py-5">
        <div
          className={cn(
            "rounded-xl border p-4",
            analysis.canExport ? "border-[#c8e0d9] bg-[#f4faf7]" : "border-[#ecd2a6] bg-[#fdf7ea]",
          )}
        >
          <p
            className={cn(
              "flex items-center gap-2 text-[13px] font-semibold",
              analysis.canExport ? "text-[#0a625a]" : "text-[#87500a]",
            )}
          >
            {analysis.canExport ? (
              <Check className="size-4" />
            ) : (
              <AlertTriangle className="size-4" />
            )}
            {analysis.canExport
              ? "Coverage is complete — ZIP export is enabled"
              : `ZIP export is blocked by ${analysis.issues.length} ${analysis.issues.length === 1 ? "issue" : "issues"}`}
          </p>
          <p className="mt-1.5 text-[11.5px] leading-5 text-ink-soft">
            {analysis.canExport
              ? `${analysis.assignedCount.toLocaleString()} pages are assigned, ${analysis.excludedCount} are explicitly excluded. The ZIP will contain ${documents.length} document${documents.length === 1 ? "" : "s"} and manifest.yaml.`
              : "Fix the items below, or intentionally exclude pages you do not want in the output. Excluded pages are omitted from the ZIP."}
          </p>
          {!analysis.canExport ? (
            <ul className="mt-2.5 space-y-1 text-[11px] leading-5 text-[#745533]">
              {analysis.issues.map((issue) => (
                <li key={issue} className="flex gap-1.5">
                  <span
                    className="mt-2 size-1 shrink-0 rounded-full bg-[#b98a48]"
                    aria-hidden="true"
                  />
                  {issue}
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        {analysis.missingPages.length ? (
          <IssueSection
            icon={<CircleDashed className="size-3.5" />}
            title="Unassigned pages"
            count={analysis.missingPages.length}
            tone="missing"
            hint="These pages are neither in a subdocument nor excluded."
          >
            <div className="flex flex-wrap gap-1.5">
              {missingRuns.map((run) => (
                <button
                  key={run.start}
                  type="button"
                  onClick={() => jump(run.start)}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-[#e4d2b3] bg-[#fcf7eb] px-2 text-[10.5px] font-medium tabular-nums text-[#7b5522] transition-colors hover:border-[#c9af86] hover:bg-[#f8eed9]"
                >
                  {run.start === run.end ? `Page ${run.start}` : `Pages ${run.start}–${run.end}`}
                  <ArrowUpRight className="size-3" />
                </button>
              ))}
            </div>
          </IssueSection>
        ) : null}

        {analysis.duplicateDetails.length ? (
          <IssueSection
            icon={<Copy className="size-3.5" />}
            title="Duplicate pages"
            count={analysis.duplicateDetails.length}
            tone="danger"
            hint="These pages appear in more than one subdocument."
          >
            <div className="max-h-52 space-y-1 overflow-y-auto pr-1">
              {analysis.duplicateDetails.map((duplicate) => (
                <button
                  key={duplicate.page}
                  type="button"
                  onClick={() => jump(duplicate.page)}
                  className="flex w-full items-start gap-2 rounded-md border border-transparent px-1.5 py-1.5 text-left transition-colors hover:border-[#efd2cd] hover:bg-[#fdf4f2]"
                >
                  <span className="mt-0.5 inline-flex min-w-9 items-center justify-center rounded bg-danger-soft px-1.5 py-0.5 text-[9.5px] font-semibold tabular-nums text-danger">
                    p. {duplicate.page}
                  </span>
                  <span className="flex flex-wrap items-center gap-1.5">
                    {duplicate.documents.map((owner) => {
                      const index = indexById.get(owner.id) ?? 0;
                      return (
                        <span
                          key={owner.id}
                          className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-1.5 py-0.5 text-[9.5px] text-ink-soft"
                        >
                          <span
                            className="size-1.5 rounded-full"
                            style={{ backgroundColor: segmentColor(index).solid }}
                          />
                          {owner.title || `Document ${index + 1}`}
                        </span>
                      );
                    })}
                  </span>
                  <ArrowUpRight className="ml-auto mt-1 size-3 shrink-0 text-ink-faint" />
                </button>
              ))}
            </div>
          </IssueSection>
        ) : null}

        {analysis.conflictingPages.length ? (
          <IssueSection
            icon={<Ban className="size-3.5" />}
            title="Assigned and excluded"
            count={analysis.conflictingPages.length}
            tone="danger"
            hint="A page cannot be both inside a document and excluded."
          >
            <div className="flex flex-wrap gap-1.5">
              {conflictRuns.map((run) => (
                <button
                  key={run.start}
                  type="button"
                  onClick={() => jump(run.start)}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-[#efc8c3] bg-[#fdf4f2] px-2 text-[10.5px] font-medium tabular-nums text-danger transition-colors hover:border-danger"
                >
                  {run.start === run.end ? `Page ${run.start}` : `Pages ${run.start}–${run.end}`}
                  <ArrowUpRight className="size-3" />
                </button>
              ))}
            </div>
          </IssueSection>
        ) : null}

        {emptyDocuments.length ? (
          <IssueSection
            icon={<Layers3 className="size-3.5" />}
            title="Empty subdocuments"
            count={emptyDocuments.length}
            tone="warn"
            hint="Remove these, give them pages, or merge them with a neighbor."
          >
            <div className="flex flex-wrap gap-1.5">
              {emptyDocuments.map((document) => {
                const index = indexById.get(document.id) ?? 0;
                return (
                  <span
                    key={document.id}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#e4d2b3] bg-[#fcf7eb] px-2 py-1 text-[10.5px] text-[#7b5522]"
                  >
                    <span
                      className="size-1.5 rounded-full"
                      style={{ backgroundColor: segmentColor(index).solid }}
                    />
                    {document.title || `Document ${index + 1}`}
                  </span>
                );
              })}
            </div>
          </IssueSection>
        ) : null}

        {analysis.excludedCount ? (
          <div className="rounded-lg border border-line-soft bg-surface-muted px-3.5 py-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
              Excluded from output
            </p>
            <p className="mt-1 text-[11px] leading-5 text-ink-soft">
              {analysis.excludedCount} page{analysis.excludedCount === 1 ? "" : "s"} ·{" "}
              {formatRanges([...analysis.excludedSet])}
            </p>
            <p className="mt-1 text-[10px] leading-4 text-ink-faint">
              Excluded pages are deliberately left out of the ZIP. Restore any page from the
              Excluded filter if this was a mistake.
            </p>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

function IssueSection({
  icon,
  title,
  count,
  tone,
  hint,
  children,
}: {
  icon: ReactNode;
  title: string;
  count: number;
  tone: "missing" | "danger" | "warn";
  hint: string;
  children: ReactNode;
}) {
  return (
    <section>
      <div className="mb-2 flex items-center gap-2">
        <span
          className={cn(
            "grid size-6 place-items-center rounded-md border",
            tone === "missing" && "border-[#e4d2b3] bg-[#fcf7eb] text-[#8a5a16]",
            tone === "danger" && "border-[#efc8c3] bg-danger-soft text-danger",
            tone === "warn" && "border-[#e4d2b3] bg-warn-soft text-warn",
          )}
        >
          {icon}
        </span>
        <h3 className="text-[12px] font-semibold text-ink">{title}</h3>
        <span className="rounded-full border border-line bg-surface px-1.5 py-0.5 text-[9.5px] tabular-nums text-ink-soft">
          {count}
        </span>
      </div>
      <p className="mb-2 pl-8 text-[10.5px] text-ink-faint">{hint}</p>
      <div className="pl-8">{children}</div>
    </section>
  );
}
