import { useMemo, useState, type CSSProperties } from "react";
import type { Segment } from "@/api/types";
import { DANGER_COLOR, EXCLUDED_COLOR, MISSING_COLOR, segmentColor } from "@/lib/colors";
import type { SplitAnalysis } from "@/lib/split";
import { cn } from "@/lib/utils";

interface CoverageRibbonProps {
  documents: Segment[];
  analysis: SplitAnalysis;
  pageCount: number;
  onJump: (page: number) => void;
  className?: string;
}

function ownerDescription(owners: Segment[]): string {
  if (!owners.length) return "Unassigned";
  return owners.map((owner) => owner.title || "Untitled").join(" + ");
}

export function CoverageRibbon({
  documents,
  analysis,
  pageCount,
  onJump,
  className,
}: CoverageRibbonProps) {
  const [hovered, setHovered] = useState<number | null>(null);
  const indexById = useMemo(
    () => new Map(documents.map((document, index) => [document.id, index])),
    [documents],
  );

  if (pageCount <= 0) return null;

  const ticks = [
    ...new Set([
      1,
      Math.round(pageCount * 0.25),
      Math.round(pageCount * 0.5),
      Math.round(pageCount * 0.75),
      pageCount,
    ]),
  ];

  const styleFor = (page: number): CSSProperties => {
    if (analysis.conflictSet.has(page) || analysis.duplicateSet.has(page)) {
      return { backgroundColor: DANGER_COLOR };
    }
    const owners = analysis.byPage.get(page);
    if (owners?.length) {
      return { backgroundColor: segmentColor(indexById.get(owners[0].id) ?? 0).solid };
    }
    if (analysis.excludedSet.has(page)) {
      return {
        backgroundColor: EXCLUDED_COLOR,
        backgroundImage:
          "repeating-linear-gradient(135deg, rgba(255,253,248,0.5) 0 1.5px, transparent 1.5px 4px)",
      };
    }
    return { backgroundColor: MISSING_COLOR };
  };

  const hoveredOwners = hovered != null ? (analysis.byPage.get(hovered) ?? []) : [];
  const hoveredText =
    hovered == null
      ? null
      : analysis.conflictSet.has(hovered)
        ? `Page ${hovered} · assigned and excluded`
        : analysis.duplicateSet.has(hovered)
          ? `Page ${hovered} · in ${hoveredOwners.length} documents: ${ownerDescription(hoveredOwners)}`
          : hoveredOwners.length
            ? `Page ${hovered} · ${ownerDescription(hoveredOwners)}`
            : analysis.excludedSet.has(hovered)
              ? `Page ${hovered} · excluded`
              : `Page ${hovered} · unassigned`;

  return (
    <div className={cn("min-w-0", className)}>
      <div className="flex items-center gap-3">
        <div
          className="flex h-[18px] min-w-0 flex-1 overflow-hidden rounded-[3px] border border-[#cbc3b3] bg-paper-deep shadow-[inset_0_1px_2px_rgb(60_50_30/0.08)]"
          role="group"
          aria-label="Coverage ribbon. Click a page to jump to it."
        >
          {Array.from({ length: pageCount }, (_, index) => index + 1).map((page) => {
            const owners = analysis.byPage.get(page) ?? [];
            const description = analysis.conflictSet.has(page)
              ? "assigned and excluded"
              : analysis.duplicateSet.has(page)
                ? `in ${owners.length} documents`
                : analysis.excludedSet.has(page)
                  ? "excluded"
                  : owners.length
                    ? ownerDescription(owners)
                    : "unassigned";
            return (
              <button
                key={page}
                type="button"
                title={`Page ${page} · ${description}`}
                aria-label={`Page ${page}, ${description}`}
                onClick={() => onJump(page)}
                onMouseEnter={() => setHovered(page)}
                onFocus={() => setHovered(page)}
                onMouseLeave={() => setHovered((current) => (current === page ? null : current))}
                onBlur={() => setHovered((current) => (current === page ? null : current))}
                className={cn(
                  "h-full min-w-0 flex-1 border-0 p-0 transition-[filter,transform] duration-100 hover:z-10 hover:brightness-110 focus-visible:z-20 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                  hovered === page && "z-10 brightness-110",
                )}
                style={{
                  ...styleFor(page),
                  boxShadow: "inset -1px 0 0 rgba(255,253,248,0.32)",
                }}
              />
            );
          })}
        </div>
        <div className="hidden w-[232px] shrink-0 justify-end md:flex">
          <p
            className="truncate text-right text-[10.5px] text-ink-soft"
            title={hoveredText ?? undefined}
          >
            {hoveredText ?? (
              <span className="text-ink-faint">Hover the ribbon to inspect a page</span>
            )}
          </p>
        </div>
      </div>

      <div className="relative mt-1 h-3 select-none text-[9px] font-medium tabular-nums text-ink-faint">
        {ticks.map((tick, index) => (
          <span
            key={tick}
            className={cn(
              "absolute top-0",
              index === 0
                ? "translate-x-0"
                : index === ticks.length - 1
                  ? "-translate-x-full"
                  : "-translate-x-1/2",
            )}
            style={{ left: `${((tick - 1) / Math.max(1, pageCount - 1)) * 100}%` }}
          >
            {tick}
          </span>
        ))}
      </div>
    </div>
  );
}
