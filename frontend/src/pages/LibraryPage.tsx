import { useRef } from "react";
import { FileSearch, Layers3, RefreshCw, Scissors, Sparkles } from "lucide-react";
import { useDocuments } from "@/api/hooks";
import { DocumentList } from "@/components/library/DocumentList";
import { UploadDropzone } from "@/components/library/UploadDropzone";
import { TopBar } from "@/components/layout/TopBar";
import { Button } from "@/components/ui/Button";
import { pluralize } from "@/lib/utils";

const WORKFLOW = [
  {
    icon: <FileSearch className="size-4" />,
    title: "OCR the scan",
    description: "Add a searchable PP-OCRv6 text layer, page by page.",
  },
  {
    icon: <Scissors className="size-4" />,
    title: "Split into records",
    description: "Paint page ranges into tinted subdocuments.",
  },
  {
    icon: <Layers3 className="size-4" />,
    title: "Export clean PDFs",
    description: "Download a ZIP with a manifest, or the split YAML.",
  },
];

export function LibraryPage() {
  const query = useDocuments();
  const uploadRef = useRef<HTMLDivElement>(null);
  const documents = query.data ?? [];

  const scrollToUpload = () => {
    uploadRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    const button = uploadRef.current?.querySelector<HTMLElement>("[role=button]");
    button?.focus({ preventScroll: true });
  };

  return (
    <div className="min-h-screen bg-paper">
      <TopBar />

      <div className="paper-grid border-b border-line/70 bg-[radial-gradient(ellipse_at_top,#fbf8f0_0%,#f5f2ea_55%)]">
        <div className="mx-auto grid w-full max-w-[1280px] gap-8 px-4 pt-10 pb-10 sm:px-6 lg:grid-cols-[minmax(0,0.92fr)_minmax(440px,1.08fr)] lg:items-center lg:gap-12 lg:pt-14 lg:pb-12">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-[#cfded7] bg-[#edf5f0] px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-[#0b5c56]">
              <Sparkles className="size-3" />
              OCR · split · export
            </div>
            <h1 className="mt-5 max-w-xl font-display text-[40px] font-semibold leading-[1.05] tracking-[-0.025em] text-ink sm:text-[46px]">
              Turn a scanned bundle into{" "}
              <span className="relative whitespace-nowrap text-accent">
                tidy documents
                <span className="absolute -bottom-1 left-0 h-[2px] w-full rounded bg-[#a8d8cf]" />
              </span>
              .
            </h1>
            <p className="mt-5 max-w-lg text-[14px] leading-6 text-ink-soft">
              A quiet, local workspace for long PDFs. OCR every page, carve the bundle into
              subdocuments, and check that every sheet has a home before you export.
            </p>

            <ol className="mt-7 space-y-3.5">
              {WORKFLOW.map((step, index) => (
                <li key={step.title} className="flex items-start gap-3">
                  <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full border border-line bg-surface text-[11px] font-semibold tabular-nums text-ink-soft shadow-[0_1px_1px_rgb(60_50_30/0.04)]">
                    {index + 1}
                  </span>
                  <div>
                    <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-ink">
                      <span className="text-accent">{step.icon}</span>
                      {step.title}
                    </p>
                    <p className="mt-0.5 text-[11.5px] leading-5 text-ink-soft">
                      {step.description}
                    </p>
                  </div>
                </li>
              ))}
            </ol>

            <p className="mt-7 text-[10.5px] font-medium uppercase tracking-[0.16em] text-ink-faint">
              512 MB limit · 1-based page ranges · files never leave this machine
            </p>
          </div>

          <div ref={uploadRef} className="lg:pl-2">
            <div className="mb-3 flex items-end justify-between gap-4">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-ink-faint">
                  Start here
                </p>
                <h2 className="mt-0.5 font-display text-xl text-ink">Upload a scanned PDF</h2>
              </div>
              <a
                href="https://huggingface.co/PaddlePaddle/PP-OCRv6_medium_det"
                target="_blank"
                rel="noopener noreferrer"
                title="PP-OCRv6 medium on Hugging Face"
                className="rounded-full border border-line bg-surface px-2.5 py-1 text-[10px] text-ink-soft transition-colors hover:border-accent hover:text-accent"
              >
                PP-OCRv6 medium
              </a>
            </div>
            <UploadDropzone />
          </div>
        </div>
      </div>

      <main className="mx-auto w-full max-w-[1280px] px-4 py-9 sm:px-6">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-ink-faint">
              Local library
            </p>
            <h2 className="mt-1 font-display text-[26px] text-ink">Your documents</h2>
            <p className="mt-1 text-[12px] text-ink-soft">
              {documents.length
                ? `${documents.length.toLocaleString()} ${pluralize(documents.length, "PDF")} in this workspace.`
                : "Everything you upload appears here."}
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void query.refetch()}
            disabled={query.isFetching}
          >
            <RefreshCw className={query.isFetching ? "size-3.5 animate-spin" : "size-3.5"} />
            Refresh
          </Button>
        </div>

        <DocumentList
          documents={documents}
          loading={query.isPending}
          error={query.isError ? query.error : null}
          onRetry={() => void query.refetch()}
          onUploadClick={scrollToUpload}
        />

        <footer className="mt-10 flex flex-wrap items-center justify-between gap-2 border-t border-line-soft pt-5 text-[10.5px] text-ink-faint">
          <span>Document Sorter · local workflow</span>
          <span>OCR runs locally with PP-OCRv6.</span>
        </footer>
      </main>
    </div>
  );
}
