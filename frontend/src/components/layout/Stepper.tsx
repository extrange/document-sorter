import type { MouseEvent, ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Check, FileUp, Lock, ScanText, Scissors, ShieldCheck } from "lucide-react";
import type { DocumentDetail } from "@/api/types";
import { useDocumentWorkspace } from "@/components/layout/DocumentContext";
import { cn } from "@/lib/utils";

type StepState = "complete" | "current" | "upcoming" | "locked";

interface Step {
  label: string;
  short: string;
  path: string;
  route: string;
  icon: ReactNode;
}

export function Stepper({ document }: { document: DocumentDetail }) {
  const location = useLocation();
  const navigate = useNavigate();
  const workspace = useDocumentWorkspace();
  const ocrDone = document.ocr.status === "done";

  const steps: Step[] = [
    {
      label: "Upload",
      short: "Upload",
      path: "/",
      route: "library",
      icon: <FileUp className="size-3.5" />,
    },
    {
      label: "Run OCR",
      short: "OCR",
      path: `/documents/${document.id}/ocr`,
      route: "ocr",
      icon: <ScanText className="size-3.5" />,
    },
    {
      label: "Split pages",
      short: "Split",
      path: `/documents/${document.id}/split`,
      route: "split",
      icon: <Scissors className="size-3.5" />,
    },
    {
      label: "Review & export",
      short: "Review",
      path: `/documents/${document.id}/review`,
      route: "review",
      icon: <ShieldCheck className="size-3.5" />,
    },
  ];

  const currentPath = location.pathname;
  const currentIndex = steps.findIndex((step) => {
    if (step.route === "ocr") return currentPath === step.path;
    if (step.route === "split") return currentPath === step.path;
    if (step.route === "review") return currentPath === step.path;
    return false;
  });

  const stateFor = (index: number): StepState => {
    if (index >= 2 && !ocrDone) return "locked";
    if (index === currentIndex) return "current";
    if (index === 0) return "complete";
    if (index === 1) return ocrDone ? "complete" : "upcoming";
    if (index === 2)
      return currentIndex === 3 && document.validation.can_export ? "complete" : "upcoming";
    return "upcoming";
  };

  const openStep = async (event: MouseEvent, step: Step, state: StepState) => {
    if (state === "locked") {
      event.preventDefault();
      return;
    }
    if (state === "current") {
      event.preventDefault();
      return;
    }
    event.preventDefault();
    if (workspace) {
      const ok = await workspace.flush();
      if (!ok) return;
    }
    navigate(step.path);
  };

  return (
    <nav aria-label="Document workflow" className="flex items-center gap-0.5">
      {steps.map((step, index) => {
        const state = stateFor(index);
        const isLast = index === steps.length - 1;
        return (
          <div key={step.route} className="flex items-center">
            <button
              type="button"
              onClick={(event) => void openStep(event, step, state)}
              disabled={state === "locked" || state === "current"}
              aria-current={state === "current" ? "step" : undefined}
              title={state === "locked" ? "Finish OCR to unlock this step" : step.label}
              className={cn(
                "group flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors",
                state === "current" &&
                  "border-[#a8d8cf] bg-accent-soft text-[#0a5c55] shadow-[inset_0_0_0_1px_rgb(15_118_110/0.06)]",
                state === "complete" &&
                  "border-transparent bg-transparent text-ink-soft hover:border-line hover:bg-surface",
                state === "upcoming" &&
                  "border-transparent bg-transparent text-ink-faint hover:border-line hover:bg-surface hover:text-ink-soft",
                state === "locked" &&
                  "cursor-not-allowed border-transparent bg-transparent text-[#aaa393]",
              )}
            >
              <span
                className={cn(
                  "grid size-5 shrink-0 place-items-center rounded-full border text-[10px]",
                  state === "current" && "border-accent bg-accent text-white",
                  state === "complete" && "border-[#b9d7ce] bg-[#eaf3ee] text-accent",
                  state === "upcoming" && "border-line bg-surface text-ink-faint",
                  state === "locked" && "border-[#e1dbcf] bg-[#f0ece2] text-[#aaa393]",
                )}
                aria-hidden="true"
              >
                {state === "complete" ? (
                  <Check className="size-3" strokeWidth={2.5} />
                ) : state === "locked" ? (
                  <Lock className="size-2.5" />
                ) : (
                  index + 1
                )}
              </span>
              <span className="hidden sm:inline">
                <span className="sr-only">{step.label}</span>
                <span aria-hidden="true">{step.short}</span>
              </span>
            </button>
            {!isLast ? (
              <span
                className={cn(
                  "mx-0.5 h-px w-3 shrink-0",
                  state === "complete" ? "bg-[#b9d7ce]" : "bg-line",
                )}
                aria-hidden="true"
              />
            ) : null}
          </div>
        );
      })}
    </nav>
  );
}
