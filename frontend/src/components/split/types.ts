export type SplitView = "source" | "document";

/** Page-card width (px) bounds for the splitter size slider. */
export const PAGE_CARD_MIN_WIDTH = 88;
export const PAGE_CARD_MAX_WIDTH = 420;
export const PAGE_CARD_DEFAULT_WIDTH = 140;
export const PAGE_CARD_WIDTH_STEP = 4;

export const PAGE_CARD_WIDTH_STORAGE_KEY = "document-sorter.splitter.pageCardWidth";
/** Pre-slider storage key holding "small" | "medium" | "large". */
export const LEGACY_PAGE_CARD_SIZE_STORAGE_KEY = "document-sorter.splitter.pageCardSize";

const LEGACY_PAGE_CARD_WIDTHS: Record<string, number> = {
  small: 124,
  medium: 176,
  large: 264,
};

export function clampPageCardWidth(value: number): number {
  if (!Number.isFinite(value)) return PAGE_CARD_DEFAULT_WIDTH;
  return Math.min(PAGE_CARD_MAX_WIDTH, Math.max(PAGE_CARD_MIN_WIDTH, Math.round(value)));
}

/**
 * Resolve a stored card width. Accepts the current numeric format and
 * migrates the legacy "small" / "medium" / "large" values.
 */
export function parsePageCardWidth(value: string | null): number {
  if (value == null) return PAGE_CARD_DEFAULT_WIDTH;
  const legacy = LEGACY_PAGE_CARD_WIDTHS[value];
  if (legacy != null) return legacy;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? clampPageCardWidth(parsed) : PAGE_CARD_DEFAULT_WIDTH;
}

export type SplitFilter =
  | { kind: "all" }
  | { kind: "document"; documentId: string }
  | { kind: "missing" }
  | { kind: "duplicates" }
  | { kind: "excluded" };

export function filterKindLabel(kind: SplitFilter["kind"]): string {
  switch (kind) {
    case "all":
      return "All pages";
    case "document":
      return "Document";
    case "missing":
      return "Missing";
    case "duplicates":
      return "Duplicates";
    case "excluded":
      return "Excluded";
  }
}
