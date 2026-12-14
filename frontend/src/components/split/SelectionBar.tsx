import type { ReactNode } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Ban, ChevronDown, LoaderCircle, Plus, RotateCcw, RotateCw, Undo2, X } from "lucide-react";
import type { PageRotationMode, Segment } from "@/api/types";
import { segmentColor } from "@/lib/colors";
import { cn } from "@/lib/utils";

interface SelectionBarProps {
  documents: Segment[];
  selectedCount: number;
  rotating?: boolean;
  rotationDisabled?: boolean;
  canResetRotation?: boolean;
  onRotate: (mode: PageRotationMode) => void;
  onAssign: (documentId: string) => void;
  onNewDocument: () => void;
  onExclude: () => void;
  onUnassign: () => void;
  onClear: () => void;
}

export function SelectionBar({
  documents,
  selectedCount,
  rotating = false,
  rotationDisabled = false,
  canResetRotation = false,
  onRotate,
  onAssign,
  onNewDocument,
  onExclude,
  onUnassign,
  onClear,
}: SelectionBarProps) {
  if (selectedCount <= 0) return null;

  return (
    <div className="fixed bottom-4 left-1/2 z-40 w-[calc(100vw-2rem)] max-w-[860px] -translate-x-1/2 sm:bottom-5">
      <div
        className="animate-fade-up flex flex-wrap items-center gap-2 rounded-xl border border-[#3b4741] bg-[#202b26] px-3 py-2.5 text-[#f7f4ea] shadow-[0_10px_35px_-8px_rgb(30_41_37/0.55)]"
        role="region"
        aria-label="Selection actions"
      >
        <div className="mr-1 flex items-center gap-2 pl-1">
          <span className="grid size-6 place-items-center rounded-full bg-[#0f766e] text-[10px] font-bold tabular-nums text-white">
            {selectedCount > 99 ? "99+" : selectedCount}
          </span>
          <span className="whitespace-nowrap text-[11.5px] font-medium">
            {selectedCount === 1 ? "page selected" : "pages selected"}
          </span>
          {rotating ? (
            <LoaderCircle
              className="size-3.5 animate-spin text-[#8fd0c4]"
              aria-label="Rotating selected pages"
            />
          ) : null}
        </div>

        <div className="hidden h-5 w-px bg-[#435049] sm:block" aria-hidden="true" />

        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <button
              type="button"
              disabled={!documents.length}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#526059] bg-[#2a3630] px-2.5 text-[11px] font-medium text-[#f7f4ea] transition-colors hover:border-[#6b7a72] hover:bg-[#334039] disabled:pointer-events-none disabled:opacity-40"
            >
              Assign to
              <ChevronDown className="size-3.5" />
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              sideOffset={8}
              align="start"
              className="z-[70] max-h-72 w-64 overflow-y-auto rounded-lg border border-line bg-surface p-1.5 text-ink shadow-lift"
            >
              <DropdownMenu.Label className="px-2 py-1.5 text-[9.5px] font-semibold uppercase tracking-[0.15em] text-ink-faint">
                Assign {selectedCount} {selectedCount === 1 ? "page" : "pages"} to
              </DropdownMenu.Label>
              {documents.map((document, index) => {
                const color = segmentColor(index);
                return (
                  <DropdownMenu.Item
                    key={document.id}
                    onSelect={() => onAssign(document.id)}
                    className="flex cursor-pointer select-none items-center gap-2 rounded-md px-2 py-2 text-[11.5px] outline-none data-[highlighted]:bg-paper-deep"
                  >
                    <span
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: color.solid }}
                    />
                    <span className="min-w-0 flex-1 truncate">
                      {document.title || `Document ${index + 1}`}
                    </span>
                    <span className="text-[9.5px] tabular-nums text-ink-faint">
                      {document.pages.length}
                    </span>
                  </DropdownMenu.Item>
                );
              })}
              {!documents.length ? (
                <p className="px-2 py-3 text-[11px] text-ink-faint">
                  Add a subdocument first, then assign pages.
                </p>
              ) : null}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>

        <div
          role="group"
          aria-label="Rotate selected pages"
          aria-busy={rotating}
          className="flex items-center gap-0.5 rounded-md border border-[#526059] bg-[#2a3630] p-0.5"
        >
          <RotationAction
            label="Rotate selected pages left 90 degrees"
            disabled={rotationDisabled}
            onClick={() => onRotate("left")}
          >
            <RotateCcw className="size-3.5" />
          </RotationAction>
          <RotationAction
            label="Rotate selected pages right 90 degrees"
            disabled={rotationDisabled}
            onClick={() => onRotate("right")}
          >
            <RotateCw className="size-3.5" />
          </RotationAction>
          <RotationAction
            label="Reset rotation on selected pages"
            disabled={rotationDisabled || !canResetRotation}
            onClick={() => onRotate("reset")}
          >
            <span className="text-[10px] font-semibold tabular-nums">0°</span>
          </RotationAction>
        </div>

        <SelectionAction onClick={onNewDocument}>
          <Plus className="size-3.5" />
          <span className="hidden sm:inline">Move to new document</span>
          <span className="sm:hidden">New doc</span>
        </SelectionAction>

        <SelectionAction onClick={onExclude}>
          <Ban className="size-3.5" />
          Exclude
        </SelectionAction>

        <SelectionAction onClick={onUnassign}>
          <Undo2 className="size-3.5" />
          Unassign
        </SelectionAction>

        <SelectionAction onClick={onClear} className="ml-auto text-[#cfc9ba]">
          <X className="size-3.5" />
          <span className="hidden sm:inline">Clear</span>
        </SelectionAction>
      </div>
    </div>
  );
}

function RotationAction({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="grid size-7 place-items-center rounded text-[#eef2ee] transition-colors hover:bg-[#3a4841] disabled:cursor-not-allowed disabled:opacity-35"
    >
      {children}
    </button>
  );
}

function SelectionAction({
  children,
  onClick,
  className,
}: {
  children: ReactNode;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-md border border-transparent px-2 text-[11px] font-medium transition-colors hover:border-[#526059] hover:bg-[#2a3630]",
        className,
      )}
    >
      {children}
    </button>
  );
}
