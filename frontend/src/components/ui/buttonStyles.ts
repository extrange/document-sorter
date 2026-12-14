import { cn } from "@/lib/utils";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "outline" | "warm";
export type ButtonSize = "sm" | "md" | "lg" | "icon" | "icon-sm";

export function buttonStyles({
  variant = "secondary",
  size = "md",
  className,
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
} = {}): string {
  return cn(
    "inline-flex select-none items-center justify-center gap-2 rounded-lg font-medium transition-[background-color,border-color,color,box-shadow,transform] duration-150",
    "disabled:pointer-events-none disabled:opacity-45",
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
    "active:translate-y-px",
    size === "sm" && "h-8 px-2.5 text-xs",
    size === "md" && "h-9 px-3.5 text-[13px]",
    size === "lg" && "h-11 px-5 text-sm",
    size === "icon" && "size-9 p-0",
    size === "icon-sm" && "size-8 p-0",
    variant === "primary" &&
      "border border-accent bg-accent text-white shadow-[0_1px_1px_rgb(15_118_110/0.25)] hover:border-accent-strong hover:bg-accent-strong",
    variant === "secondary" &&
      "border border-line bg-surface text-ink shadow-[0_1px_1px_rgb(60_50_30/0.04)] hover:border-[#cbc3b2] hover:bg-[#fffefa]",
    variant === "ghost" &&
      "border border-transparent text-ink-soft hover:bg-[#eae4d7] hover:text-ink",
    variant === "outline" &&
      "border border-[#c9c1b0] bg-transparent text-ink hover:border-ink-soft hover:bg-surface",
    variant === "danger" &&
      "border border-[#e3b4ae] bg-danger-soft text-danger hover:border-danger hover:bg-[#f9deda]",
    variant === "warm" &&
      "border border-[#d9c7a5] bg-warn-soft text-[#7c4406] hover:border-[#c6ae82] hover:bg-[#f8e5c5]",
    className,
  );
}
