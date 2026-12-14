import type { ReactNode } from "react";
import { AlertTriangle, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  details?: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  loading?: boolean;
  tone?: "danger" | "primary";
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  details,
  confirmLabel,
  onConfirm,
  loading = false,
  tone = "danger",
}: ConfirmDialogProps) {
  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!loading) onOpenChange(next);
      }}
      title={title}
      description={description}
      icon={
        <span
          className={
            tone === "danger"
              ? "grid size-10 place-items-center rounded-full bg-danger-soft text-danger"
              : "grid size-10 place-items-center rounded-full bg-warn-soft text-warn"
          }
        >
          <AlertTriangle className="size-5" />
        </span>
      }
      className="max-w-md"
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={loading}>
            Cancel
          </Button>
          <Button
            variant={tone === "danger" ? "danger" : "primary"}
            onClick={onConfirm}
            disabled={loading}
          >
            {tone === "danger" ? <Trash2 className="size-4" /> : null}
            {loading ? "Working…" : confirmLabel}
          </Button>
        </>
      }
    >
      {details ? (
        <div className="px-5 py-4 text-[13px] leading-6 text-ink-soft">{details}</div>
      ) : (
        <div className="sr-only">Confirmation required.</div>
      )}
    </Modal>
  );
}
