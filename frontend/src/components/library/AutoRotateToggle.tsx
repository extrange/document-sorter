import { RotateCw } from "lucide-react";
import { cn } from "@/lib/utils";

interface AutoRotateToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}

export function AutoRotateToggle({ checked, onChange, disabled = false }: AutoRotateToggleProps) {
  return (
    <label
      className={cn(
        "flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 transition-colors",
        checked ? "border-[#a8d8cf] bg-[#f0f8f4]" : "border-line-soft bg-surface-muted",
        disabled && "cursor-not-allowed opacity-60",
      )}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        disabled={disabled}
        className="mt-0.5 size-3.5 shrink-0 accent-[#0f766e]"
      />
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 text-[11.5px] font-semibold text-ink">
          <RotateCw className="size-3.5 text-accent" />
          Auto-reorient pages
        </span>
        <span className="mt-0.5 block text-[10.5px] leading-4 text-ink-soft">
          Detect sideways or upside-down pages and turn them upright before OCR. Conservative:
          low-confidence pages are left as scanned.
        </span>
      </span>
    </label>
  );
}
