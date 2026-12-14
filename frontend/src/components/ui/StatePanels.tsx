import type { ReactNode } from "react";
import { AlertCircle, FileQuestion, LockKeyhole, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";

interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({ icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-xl border border-dashed border-[#cfc7b5] bg-surface-muted px-6 py-14 text-center",
        className,
      )}
    >
      <div className="grid size-12 place-items-center rounded-full border border-line bg-surface text-ink-faint shadow-card">
        {icon ?? <FileQuestion className="size-5" />}
      </div>
      <h3 className="mt-4 font-display text-lg text-ink">{title}</h3>
      <p className="mt-1 max-w-md text-[13px] leading-6 text-ink-soft">{description}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  className?: string;
}

export function ErrorState({
  title = "Something went wrong",
  message,
  onRetry,
  className,
}: ErrorStateProps) {
  return (
    <div
      className={cn(
        "rounded-xl border border-[#e7b6b0] bg-danger-soft/60 px-6 py-10 text-center",
        className,
      )}
      role="alert"
    >
      <div className="mx-auto grid size-11 place-items-center rounded-full bg-surface text-danger shadow-card">
        <AlertCircle className="size-5" />
      </div>
      <h2 className="mt-3 font-display text-xl text-ink">{title}</h2>
      <p className="mx-auto mt-1 max-w-lg text-[13px] leading-6 text-ink-soft">{message}</p>
      {onRetry ? (
        <Button variant="secondary" className="mt-4" onClick={onRetry}>
          <RotateCcw className="size-4" />
          Try again
        </Button>
      ) : null}
    </div>
  );
}

interface LockedStateProps {
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
}

export function LockedState({ title, description, action, className }: LockedStateProps) {
  return (
    <div
      className={cn(
        "mx-auto flex max-w-2xl flex-col items-center rounded-2xl border border-[#ddcfb3] bg-surface px-8 py-14 text-center shadow-card",
        className,
      )}
    >
      <div className="relative grid size-16 place-items-center rounded-2xl border border-[#d9c7a5] bg-warn-soft">
        <LockKeyhole className="size-7 text-warn" />
        <span className="absolute -right-1 -top-1 size-3 rounded-full border-2 border-surface bg-warn" />
      </div>
      <p className="mt-5 text-[10px] font-semibold uppercase tracking-[0.22em] text-warn">
        Step locked
      </p>
      <h2 className="mt-1 font-display text-2xl text-ink">{title}</h2>
      <p className="mt-2 max-w-md text-sm leading-6 text-ink-soft">{description}</p>
      {action ? (
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">{action}</div>
      ) : null}
    </div>
  );
}
