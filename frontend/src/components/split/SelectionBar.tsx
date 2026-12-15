import type { ReactNode } from "react";
import {
  Ban,
  ChevronDown,
  Expand,
  LoaderCircle,
  Plus,
  RotateCcw,
  RotateCw,
  Undo2,
  X,
} from "lucide-react";
import type { PageRotationMode, Segment } from "@/api/types";
import { DocumentPicker } from "@/components/split/DocumentPicker";
import { SELECTION_COLOR } from "@/lib/colors";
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
  /** The one selected page, when exactly one page is selected. */
  singleSelectedPage?: number | null;
  onPreview?: (page: number) => void;
  selectionAllExcluded?: boolean;
  onRestore?: () => void;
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
  singleSelectedPage = null,
  onPreview,
  selectionAllExcluded = false,
  onRestore,
}: SelectionBarProps) {
  if (selectedCount <= 0) return null;

  return (
    <div className="fixed bottom-4 left-1/2 z-40 w-[calc(100vw-1rem)] max-w-[860px] -translate-x-1/2 sm:bottom-5 xl:hidden">
      <div
        className="animate-fade-up flex flex-nowrap items-center gap-1.5 overflow-x-auto rounded-xl border border-[#3b4741] bg-[#202b26] px-2.5 py-2 text-[#f7f4ea] shadow-[0_10px_35px_-8px_rgb(30_41_37/0.55)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        role="region"
        aria-label="Selection actions"
      >
        <div className="mr-1 flex shrink-0 items-center gap-2 pl-1">
          <span
            className="grid size-6 place-items-center rounded-full text-[10px] font-bold tabular-nums text-white"
            style={{ backgroundColor: SELECTION_COLOR }}
          >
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

        {singleSelectedPage != null && onPreview ? (
          <SelectionAction onClick={() => onPreview(singleSelectedPage)}>
            <Expand className="size-3.5" />
            <span className="hidden sm:inline">Preview</span>
          </SelectionAction>
        ) : null}

        <DocumentPicker
          documents={documents}
          onSelect={onAssign}
          disabled={!documents.length}
          side="top"
          align="start"
          heading={`Assign ${selectedCount} ${selectedCount === 1 ? "page" : "pages"} to`}
          emptyLabel="Add a subdocument first, then assign pages."
          triggerTitle={documents.length ? "Assign selected pages" : "Add a subdocument first"}
          triggerClassName="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-[#526059] bg-[#2a3630] px-2.5 text-[11px] font-medium text-[#f7f4ea] transition-colors hover:border-[#6b7a72] hover:bg-[#334039] disabled:pointer-events-none disabled:opacity-40"
          triggerLabel={
            <>
              Assign to
              <ChevronDown className="size-3.5" />
            </>
          }
        />

        <div
          role="group"
          aria-label="Rotate selected pages"
          aria-busy={rotating}
          className="flex shrink-0 items-center gap-0.5 rounded-md border border-[#526059] bg-[#2a3630] p-0.5"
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

        {selectionAllExcluded && onRestore ? (
          <SelectionAction onClick={onRestore}>
            <Undo2 className="size-3.5" />
            Restore
          </SelectionAction>
        ) : (
          <SelectionAction onClick={onExclude}>
            <Ban className="size-3.5" />
            Exclude
          </SelectionAction>
        )}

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
        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-transparent px-2 text-[11px] font-medium transition-colors hover:border-[#526059] hover:bg-[#2a3630]",
        className,
      )}
    >
      {children}
    </button>
  );
}
