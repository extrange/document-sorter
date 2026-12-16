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

function firstPageOf(document: Segment): number | null {
  let first: number | null = null;
  for (const page of document.pages) {
    if (first == null || page < first) first = page;
  }
  return first;
}

export function filterAndSortDocuments(
  documents: Segment[],
  query: string,
  sort: DocumentSort,
): IndexedDocument[] {
  const indexed: IndexedDocument[] = documents
    .map((document, index) => ({ document, index }))
    .filter(({ document, index }) => matchesDocumentQuery(document, index, query));

  return indexed.sort((left, right) => {
    if (sort === "source") {
      // Order by the subdocument's first page in the source; subdocuments
      // with no pages yet go last. Creation order breaks ties.
      const leftFirst = firstPageOf(left.document);
      const rightFirst = firstPageOf(right.document);
      if (leftFirst == null && rightFirst == null) return left.index - right.index;
      if (leftFirst == null) return 1;
      if (rightFirst == null) return -1;
      return leftFirst - rightFirst || left.index - right.index;
    }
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
