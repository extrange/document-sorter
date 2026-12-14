import { useState, type ReactNode } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  Copy,
  Download,
  FileDown,
  FileUp,
  LoaderCircle,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import { api, getErrorMessage, getImportErrors } from "@/api/client";
import { useSplitYaml } from "@/api/hooks";
import type { DocumentDetail } from "@/api/types";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Skeleton } from "@/components/ui/Skeleton";
import { cn, downloadBlob, fileStem } from "@/lib/utils";

type YamlTab = "import" | "export";

interface YamlDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  documentId: string;
  filename: string;
  mode: YamlTab;
  onBeforeImport: () => Promise<boolean>;
  onImported: (document: DocumentDetail) => void;
}

const YAML_EXAMPLE = `version: 1
source: "scanned-bundle.pdf"
excluded_pages: "6, 9-10"
documents:
  - title: "Invoice"
    pages: "1-5"
  - title: "Receipts"
    pages: "7-8, 11-14"`;

export function YamlDialog({
  open,
  onOpenChange,
  documentId,
  filename,
  mode,
  onBeforeImport,
  onImported,
}: YamlDialogProps) {
  const [tab, setTab] = useState<YamlTab>(mode);
  const [importText, setImportText] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [applying, setApplying] = useState(false);
  const [loadingCurrent, setLoadingCurrent] = useState(false);
  const [copied, setCopied] = useState(false);
  const exportQuery = useSplitYaml(documentId, open && tab === "export");
  const yaml = exportQuery.data ?? null;
  const yamlLoading = exportQuery.isPending;
  const yamlError = exportQuery.isError ? getErrorMessage(exportQuery.error) : null;

  const loadCurrentSplit = async () => {
    setLoadingCurrent(true);
    setErrors([]);
    try {
      const ok = await onBeforeImport();
      if (!ok) {
        setErrors(["The current split could not be saved. Try again in a moment."]);
        return;
      }
      const content = await api.getSplitYaml(documentId);
      setImportText(content);
    } catch (error) {
      setErrors([getErrorMessage(error)]);
    } finally {
      setLoadingCurrent(false);
    }
  };

  const applyImport = async () => {
    if (!importText.trim()) {
      setErrors(["Paste a YAML split before applying it."]);
      return;
    }
    setApplying(true);
    setErrors([]);
    try {
      const ok = await onBeforeImport();
      if (!ok) {
        setErrors(["The current split could not be saved, so the import was not applied."]);
        return;
      }
      const result = await api.importSplit(documentId, importText);
      onImported(result.document);
      toast.success("Split imported from YAML", {
        description: result.warnings.length
          ? `${result.warnings.length} warning${result.warnings.length === 1 ? "" : "s"} to review.`
          : "The page assignments were replaced.",
      });
      for (const warning of result.warnings) {
        toast.warning("YAML warning", { description: warning });
      }
      onOpenChange(false);
    } catch (error) {
      setErrors(getImportErrors(error));
    } finally {
      setApplying(false);
    }
  };

  const copyYaml = async () => {
    if (!yaml) return;
    try {
      await navigator.clipboard.writeText(yaml);
      setCopied(true);
      toast.success("YAML copied to clipboard");
      window.setTimeout(() => setCopied(false), 1_600);
    } catch {
      toast.error("Could not copy. Select the text manually.");
    }
  };

  const downloadYaml = () => {
    if (!yaml) return;
    downloadBlob(yaml, `${fileStem(filename)}-split.yaml`);
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Split YAML"
      description="Round-trip page assignments as a readable, editable YAML document."
      eyebrow="Import / export"
      icon={
        <span className="grid size-10 place-items-center rounded-full border border-line bg-surface-muted text-accent">
          {tab === "import" ? <FileUp className="size-5" /> : <FileDown className="size-5" />}
        </span>
      }
      className="max-w-4xl"
      contentClassName="overflow-y-auto"
      footer={
        tab === "import" ? (
          <>
            <p className="mr-auto hidden text-[10px] leading-4 text-ink-faint sm:block">
              Applying replaces the current split.
            </p>
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={applying}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void applyImport()} disabled={applying}>
              {applying ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <FileUp className="size-4" />
              )}
              {applying ? "Applying…" : "Replace split"}
            </Button>
          </>
        ) : (
          <>
            <Button
              variant="ghost"
              onClick={() => void exportQuery.refetch()}
              disabled={exportQuery.isFetching}
            >
              <RefreshCw className={cn("size-4", exportQuery.isFetching && "animate-spin")} />
              Refresh
            </Button>
            <Button variant="secondary" onClick={() => void copyYaml()} disabled={!yaml}>
              {copied ? <Check className="size-4 text-accent" /> : <Copy className="size-4" />}
              {copied ? "Copied" : "Copy"}
            </Button>
            <Button variant="primary" onClick={downloadYaml} disabled={!yaml}>
              <Download className="size-4" />
              Download YAML
            </Button>
          </>
        )
      }
    >
      <div className="flex items-center gap-1 border-b border-line-soft bg-surface-muted px-5 pt-3">
        <TabButton
          active={tab === "import"}
          onClick={() => setTab("import")}
          icon={<FileUp className="size-3.5" />}
        >
          Import
        </TabButton>
        <TabButton
          active={tab === "export"}
          onClick={() => setTab("export")}
          icon={<FileDown className="size-3.5" />}
        >
          Export
        </TabButton>
      </div>

      {tab === "import" ? (
        <div className="px-5 py-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[11.5px] leading-5 text-ink-soft">
                Paste a split manifest. Use <span className="font-mono text-[10.5px]">pages</span>{" "}
                with 1-based, inclusive ranges. Document order becomes the ZIP output order.
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void loadCurrentSplit()}
              disabled={loadingCurrent}
            >
              {loadingCurrent ? (
                <LoaderCircle className="size-3.5 animate-spin" />
              ) : (
                <RefreshCw className="size-3.5" />
              )}
              Load current split
            </Button>
          </div>

          <div className="mt-3 flex items-start gap-2 rounded-lg border border-[#ecd2a6] bg-[#fdf7ea] px-3 py-2.5">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warn" />
            <p className="text-[10.5px] leading-4 text-[#745533]">
              Importing <span className="font-semibold">replaces the entire current split</span>,
              including titles and exclusions. It remains fully editable in the workspace
              afterwards.
            </p>
          </div>

          <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
            <div>
              <label
                htmlFor="split-yaml-import"
                className="mb-1.5 block text-[10px] font-semibold uppercase tracking-[0.15em] text-ink-faint"
              >
                YAML source
              </label>
              <textarea
                id="split-yaml-import"
                value={importText}
                onChange={(event) => {
                  setImportText(event.target.value);
                  if (errors.length) setErrors([]);
                }}
                placeholder={YAML_EXAMPLE}
                spellCheck={false}
                className="min-h-[290px] w-full resize-y rounded-lg border border-line bg-[#fffdf8] p-3.5 font-mono text-[11px] leading-5 text-ink shadow-[inset_0_1px_2px_rgb(60_50_30/0.04)] placeholder:text-ink-faint/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15"
              />

              {errors.length ? (
                <div
                  className="mt-2.5 rounded-lg border border-[#efc8c3] bg-[#fdf4f2] px-3 py-2.5"
                  role="alert"
                >
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold text-danger">
                    <AlertCircle className="size-3.5" />
                    Could not apply this YAML
                  </p>
                  <ul className="mt-1 max-h-40 space-y-1 overflow-y-auto text-[10.5px] leading-4 text-[#7b2d24]">
                    {errors.map((error, index) => (
                      <li key={`${index}-${error}`} className="flex gap-1.5">
                        <span className="mt-1.5 size-0.5 shrink-0 rounded-full bg-[#b4574c]" />
                        {error}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>

            <aside className="rounded-lg border border-line bg-surface-muted p-3.5">
              <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-ink-faint">
                Schema
              </p>
              <ul className="mt-2 space-y-1.5 text-[10.5px] leading-4 text-ink-soft">
                <li>
                  <span className="font-mono text-[10px] text-ink">version</span>: must be{" "}
                  <span className="font-mono text-[10px]">1</span>
                </li>
                <li>
                  <span className="font-mono text-[10px] text-ink">source</span>: optional filename
                </li>
                <li>
                  <span className="font-mono text-[10px] text-ink">excluded_pages</span>: ranges to
                  omit
                </li>
                <li>
                  <span className="font-mono text-[10px] text-ink">documents</span>: ordered list of
                  title + pages
                </li>
              </ul>
              <pre className="mt-3 overflow-x-auto rounded-md border border-[#ddd5c5] bg-[#fffdf8] p-2.5 font-mono text-[9.5px] leading-4 text-[#4e5a53]">
                {YAML_EXAMPLE}
              </pre>
              <p className="mt-2.5 text-[9.5px] leading-4 text-ink-faint">
                Page numbers are 1-based and ranges are inclusive. <br />
                <span className="font-mono">pages: "1-5"</span> or{" "}
                <span className="font-mono">pages: [1, 2, 3, 4, 5]</span>.
              </p>
            </aside>
          </div>
        </div>
      ) : (
        <div className="px-5 py-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <p className="max-w-lg text-[11.5px] leading-5 text-ink-soft">
              This is a snapshot of the currently saved split. Copy it, download it, or use it as a
              starting point for an import.
            </p>
            <Button variant="ghost" size="sm" onClick={() => setTab("import")}>
              <FileUp className="size-3.5" />
              Go to import
            </Button>
          </div>

          <div className="relative mt-3">
            {yamlLoading ? (
              <div className="space-y-2 rounded-lg border border-line bg-[#fffdf8] p-4">
                <Skeleton className="h-3 w-2/5" />
                <Skeleton className="h-3 w-3/5" />
                <Skeleton className="h-3 w-1/2" />
                <Skeleton className="h-3 w-4/5" />
                <Skeleton className="h-3 w-1/3" />
              </div>
            ) : yamlError ? (
              <div className="rounded-lg border border-[#efc8c3] bg-[#fdf4f2] px-4 py-5 text-center">
                <p className="text-[11.5px] font-semibold text-danger">{yamlError}</p>
                <Button
                  variant="secondary"
                  size="sm"
                  className="mt-3"
                  onClick={() => void exportQuery.refetch()}
                >
                  <RefreshCw className="size-3.5" />
                  Try again
                </Button>
              </div>
            ) : (
              <pre className="max-h-[380px] overflow-auto rounded-lg border border-line bg-[#fffdf8] p-4 font-mono text-[11px] leading-5 text-[#3e4a43]">
                {yaml ?? ""}
              </pre>
            )}
          </div>
          <p className="mt-2.5 text-[10px] leading-4 text-ink-faint">
            YAML export reflects the last saved split. Edits made a moment ago may need a refresh.
          </p>
        </div>
      )}
    </Modal>
  );
}

function TabButton({
  active,
  onClick,
  icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "-mb-px inline-flex items-center gap-1.5 rounded-t-md border-b-2 px-3 py-2 text-[11.5px] font-medium transition-colors",
        active
          ? "border-accent bg-surface text-ink"
          : "border-transparent text-ink-soft hover:bg-[#f3eee2] hover:text-ink",
      )}
    >
      {icon}
      {children}
    </button>
  );
}
