export type SplitView = "source" | "document";
export type PageCardSize = "small" | "medium" | "large";

export const PAGE_CARD_SIZE_STORAGE_KEY = "document-sorter.splitter.pageCardSize";

export function isPageCardSize(value: string | null): value is PageCardSize {
  return value === "small" || value === "medium" || value === "large";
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
