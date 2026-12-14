import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

type BadgeTone = "neutral" | "accent" | "warn" | "danger" | "info" | "outline";

const TONES: Record<BadgeTone, string> = {
  neutral: "border-[#ddd6c7] bg-[#f2eee4] text-ink-soft",
  accent: "border-[#a8d8cf] bg-accent-soft text-[#0a625a]",
  warn: "border-[#e9c995] bg-warn-soft text-[#87500a]",
  danger: "border-[#efb8b2] bg-danger-soft text-danger",
  info: "border-[#b9d3e7] bg-info-soft text-info",
  outline: "border-line bg-transparent text-ink-soft",
};

interface BadgeProps extends ComponentProps<"span"> {
  tone?: BadgeTone;
}

export function Badge({ tone = "neutral", className, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-4 whitespace-nowrap",
        TONES[tone],
        className,
      )}
      {...props}
    />
  );
}

export function Dot({ className }: { className?: string }) {
  return <span className={cn("size-1.5 rounded-full bg-current", className)} aria-hidden="true" />;
}
