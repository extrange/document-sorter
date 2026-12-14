import type { ReactNode } from "react";
import { AlertCircle, Check, Clock3, LoaderCircle, OctagonX, Play } from "lucide-react";
import type { OcrInfo, OcrPhase, OcrStatus } from "@/api/types";
import { statusLabel } from "@/components/library/ocrStatus";
import { Badge } from "@/components/ui/Badge";

const CONFIG: Record<
  OcrStatus,
  { label: string; tone: "neutral" | "warn" | "accent" | "danger" | "info"; icon: ReactNode }
> = {
  not_started: {
    label: statusLabel("not_started"),
    tone: "neutral",
    icon: <Play className="size-3" />,
  },
  queued: { label: statusLabel("queued"), tone: "warn", icon: <Clock3 className="size-3" /> },
  running: {
    label: statusLabel("running"),
    tone: "info",
    icon: <LoaderCircle className="size-3 animate-spin" />,
  },
  done: { label: statusLabel("done"), tone: "accent", icon: <Check className="size-3" /> },
  failed: {
    label: statusLabel("failed"),
    tone: "danger",
    icon: <AlertCircle className="size-3" />,
  },
  cancelled: {
    label: statusLabel("cancelled"),
    tone: "warn",
    icon: <OctagonX className="size-3" />,
  },
};

function phaseLabel(phase: OcrPhase | null): string {
  switch (phase) {
    case "preparing":
      return "Preparing";
    case "orientation":
      return "Orientation";
    case "ocr":
      return "";
    case "finalizing":
      return "Finishing";
    default:
      return "";
  }
}

export function OcrStatusBadge({
  ocr,
  showProgress = false,
}: {
  ocr: OcrInfo;
  showProgress?: boolean;
}) {
  const config = CONFIG[ocr.status] ?? {
    label: ocr.status,
    tone: "neutral" as const,
    icon: <Clock3 className="size-3" />,
  };
  const phase = phaseLabel(ocr.phase);
  return (
    <Badge tone={config.tone}>
      {config.icon}
      {config.label}
      {showProgress && ocr.status === "running"
        ? ` · ${phase ? `${phase} ` : ""}${Math.round(ocr.progress * 100)}%`
        : null}
    </Badge>
  );
}
