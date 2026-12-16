import type { MouseEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Cpu, FileStack, Zap } from "lucide-react";
import { toast } from "sonner";
import { useHealth } from "@/api/hooks";
import { useDocumentWorkspace } from "@/components/layout/DocumentContext";
import { Stepper } from "@/components/layout/Stepper";
import { Badge } from "@/components/ui/Badge";
import { deviceKind, deviceLabel } from "@/lib/device";

export function TopBar() {
  const navigate = useNavigate();
  const workspace = useDocumentWorkspace();
  const health = useHealth();
  const kind = health.data ? deviceKind(health.data.device) : null;
  const label = health.data ? deviceLabel(health.data.device) : null;
  const DeviceIcon = kind === "gpu" ? Zap : Cpu;

  const goLibrary = async () => {
    if (workspace) {
      const ok = await workspace.flush();
      if (!ok) {
        toast.error("Could not save split changes", {
          description: "Fix the save error in the workspace before leaving.",
        });
        return;
      }
    }
    navigate("/");
  };

  const openLibrary = async (event: MouseEvent<HTMLAnchorElement>) => {
    if (!workspace || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    await goLibrary();
  };

  return (
    <header className="sticky top-0 z-40 h-14 border-b border-line bg-paper/92 backdrop-blur-md">
      <div className="mx-auto flex h-full w-full max-w-[2560px] items-center justify-between gap-4 px-4 sm:px-6">
        <Link
          to="/"
          onClick={(event) => void openLibrary(event)}
          className="group flex min-w-0 items-center gap-2.5 rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
          aria-label="Document Sorter library"
        >
          <span className="grid size-8 place-items-center rounded-lg border border-[#0b5c56] bg-accent text-[#f9f7ee] shadow-[0_1px_2px_rgb(15_118_110/0.35)]">
            <FileStack className="size-4" strokeWidth={1.8} />
          </span>
          <span className="flex items-baseline gap-2">
            <span className="font-display text-[19px] font-semibold leading-none tracking-[-0.01em] text-ink">
              Document Sorter
            </span>
            {health.data?.version ? (
              <span className="hidden text-[10px] font-medium text-ink-faint sm:inline">
                v{health.data.version}
              </span>
            ) : null}
          </span>
        </Link>

        {workspace?.document ? (
          <div className="flex min-w-0 flex-1 items-center gap-3 px-1 sm:px-2">
            <span
              className="hidden min-w-0 flex-1 truncate text-[13px] font-medium text-ink md:block"
              title={workspace.document.filename}
            >
              {workspace.document.filename}
            </span>
            <span className="shrink-0">
              <Stepper document={workspace.document} />
            </span>
          </div>
        ) : null}

        <div className="flex items-center gap-3">
          {health.data ? (
            <Badge
              tone={kind === "gpu" ? "accent" : "outline"}
              className="hidden sm:inline-flex"
              title={`OCR device: ${health.data.device}`}
            >
              <DeviceIcon className="size-3" />
              {label} OCR
            </Badge>
          ) : null}
        </div>
      </div>
    </header>
  );
}
