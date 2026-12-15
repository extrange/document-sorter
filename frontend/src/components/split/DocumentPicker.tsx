import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Check, Search } from "lucide-react";
import type { Segment } from "@/api/types";
import { segmentColor } from "@/lib/colors";
import { filterAndSortDocuments } from "@/lib/documentSearch";
import { cn } from "@/lib/utils";

interface DocumentPickerProps {
  documents: Segment[];
  onSelect: (documentId: string) => void;
  triggerLabel: ReactNode;
  triggerClassName?: string;
  triggerTitle?: string;
  disabled?: boolean;
  heading?: string;
  searchPlaceholder?: string;
  emptyLabel?: string;
  side?: "top" | "bottom" | "left" | "right";
  align?: "start" | "center" | "end";
}

export function DocumentPicker({
  documents,
  onSelect,
  triggerLabel,
  triggerClassName,
  triggerTitle,
  disabled = false,
  heading,
  searchPlaceholder = "Search title, page or #",
  emptyLabel = "No matching subdocuments.",
  side = "bottom",
  align = "start",
}: DocumentPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const results = useMemo(
    () => filterAndSortDocuments(documents, query, "source"),
    [documents, query],
  );
  const activeResult = results.length ? Math.min(activeIndex, results.length - 1) : -1;

  useEffect(() => {
    if (!open || activeResult < 0) return;
    const list = listRef.current;
    const item = list?.querySelector<HTMLElement>(`[data-picker-index="${activeResult}"]`);
    if (!list || !item) return;
    const listRect = list.getBoundingClientRect();
    const itemRect = item.getBoundingClientRect();
    if (itemRect.top < listRect.top) {
      list.scrollTop -= listRect.top - itemRect.top;
    } else if (itemRect.bottom > listRect.bottom) {
      list.scrollTop += itemRect.bottom - listRect.bottom;
    }
  }, [activeResult, open]);

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) {
      setQuery("");
      setActiveIndex(0);
    }
  };

  const choose = (documentId: string) => {
    onSelect(documentId);
    setOpen(false);
  };

  return (
    <Popover.Root open={open} onOpenChange={handleOpenChange}>
      <Popover.Trigger asChild>
        <button type="button" disabled={disabled} title={triggerTitle} className={triggerClassName}>
          {triggerLabel}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          data-document-picker-content=""
          side={side}
          align={align}
          sideOffset={8}
          collisionPadding={12}
          aria-label={heading ?? "Choose a subdocument"}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            inputRef.current?.focus();
          }}
          className="z-[80] w-[min(23rem,calc(100vw-2rem))] rounded-lg border border-line bg-surface p-1.5 text-ink shadow-lift focus:outline-none"
        >
          {heading ? (
            <p className="px-2 py-1.5 text-[9.5px] font-semibold uppercase tracking-[0.15em] text-ink-faint">
              {heading}
            </p>
          ) : null}
          <div className="flex h-8 items-center gap-2 rounded-md border border-line bg-surface-muted px-2">
            <Search className="size-3.5 shrink-0 text-ink-faint" aria-hidden="true" />
            <input
              ref={inputRef}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  if (results.length) {
                    setActiveIndex(Math.min(results.length - 1, activeResult + 1));
                  }
                } else if (event.key === "ArrowUp") {
                  event.preventDefault();
                  if (results.length) setActiveIndex(Math.max(0, activeResult - 1));
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  const picked = results[activeResult];
                  if (picked) choose(picked.document.id);
                }
              }}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              className="min-w-0 flex-1 bg-transparent text-[11.5px] text-ink placeholder:text-ink-faint focus:outline-none"
            />
          </div>
          <div
            ref={listRef}
            role="listbox"
            aria-label={heading ?? "Subdocuments"}
            className="mt-1.5 max-h-72 overflow-y-auto overscroll-contain"
          >
            {results.length ? (
              results.map(({ document, index }, resultIndex) => {
                const active = resultIndex === activeResult;
                const color = segmentColor(index);
                return (
                  <button
                    key={document.id}
                    type="button"
                    role="option"
                    aria-selected={active}
                    data-picker-index={resultIndex}
                    onMouseEnter={() => setActiveIndex(resultIndex)}
                    onClick={() => choose(document.id)}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[11.5px] outline-none transition-colors",
                      active ? "bg-paper-deep text-ink" : "text-ink-soft hover:bg-paper-deep/60",
                    )}
                  >
                    <span
                      className="grid size-5 shrink-0 place-items-center rounded text-[8.5px] font-bold text-white"
                      style={{ backgroundColor: color.solid }}
                    >
                      {index + 1}
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      {document.title || `Document ${index + 1}`}
                    </span>
                    {active ? (
                      <Check className="size-3 shrink-0 text-accent" aria-hidden="true" />
                    ) : null}
                    <span className="shrink-0 text-[9.5px] tabular-nums text-ink-faint">
                      {document.pages.length}
                    </span>
                  </button>
                );
              })
            ) : (
              <p className="px-2 py-4 text-center text-[11px] text-ink-faint">{emptyLabel}</p>
            )}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
