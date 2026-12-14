export type SplitView = "source" | "document";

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
