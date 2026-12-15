import type { Segment } from "@/api/types";

export type DocumentSort = "source" | "title" | "pages-desc" | "pages-asc";

export interface IndexedDocument {
  document: Segment;
  index: number;
}

export function matchesDocumentQuery(document: Segment, index: number, rawQuery: string): boolean {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return true;
  if ((document.title || "").toLowerCase().includes(query)) return true;

  const pageNumber = numericQuery(query);
  if (pageNumber == null) return false;
  if (index + 1 === pageNumber) return true;
  return document.pages.includes(pageNumber);
}

function numericQuery(query: string): number | null {
  const match = /^(?:(?:doc(?:ument)?)\s*)?#?(\d+)$/i.exec(query);
  if (!match) return null;
  const value = Number.parseInt(match[1], 10);
  return Number.isSafeInteger(value) ? value : null;
}

export function filterAndSortDocuments(
  documents: Segment[],
  query: string,
  sort: DocumentSort,
): IndexedDocument[] {
  const indexed: IndexedDocument[] = documents
    .map((document, index) => ({ document, index }))
    .filter(({ document, index }) => matchesDocumentQuery(document, index, query));

  if (sort === "source") return indexed;

  return indexed.sort((left, right) => {
    if (sort === "title") {
      const titleOrder = (left.document.title || `Document ${left.index + 1}`).localeCompare(
        right.document.title || `Document ${right.index + 1}`,
        undefined,
        { numeric: true, sensitivity: "base" },
      );
      return titleOrder || left.index - right.index;
    }
    const pageOrder =
      sort === "pages-desc"
        ? right.document.pages.length - left.document.pages.length
        : left.document.pages.length - right.document.pages.length;
    return pageOrder || left.index - right.index;
  });
}
