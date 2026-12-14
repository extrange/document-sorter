import type {
  DocumentDetail,
  Segment,
  SplitDraft,
  SplitState,
  SplitUpdatePayload,
} from "@/api/types";
import { newSegmentId } from "@/lib/utils";

export interface DuplicateDetail {
  page: number;
  documents: Segment[];
}

export interface SplitAnalysis {
  totalPages: number;
  assignedCount: number;
  excludedCount: number;
  missingPages: number[];
  duplicatePages: number[];
  duplicateDetails: DuplicateDetail[];
  conflictingPages: number[];
  emptyDocumentIds: string[];
  issues: string[];
  canExport: boolean;
  byPage: Map<number, Segment[]>;
  excludedSet: Set<number>;
  missingSet: Set<number>;
  duplicateSet: Set<number>;
  conflictSet: Set<number>;
  pagesForDocument: Map<string, number[]>;
}

function uniqueSorted(pages: Iterable<number>, pageCount: number): number[] {
  return [...new Set(pages)]
    .filter((page) => Number.isInteger(page) && page >= 1 && page <= pageCount)
    .sort((a, b) => a - b);
}

export function fromDetail(detail: DocumentDetail): SplitDraft {
  return cloneSplit(detail.split);
}

export function fromSplitState(split: SplitState): SplitDraft {
  return cloneSplit(split);
}

export function cloneSplit(split: SplitDraft | SplitState): SplitDraft {
  return {
    documents: split.documents.map((document) => ({
      id: document.id,
      title: document.title,
      pages: [...document.pages],
    })),
    excluded_pages: [...split.excluded_pages],
  };
}

/** Clamp, dedupe and sort pages without changing document ownership. */
export function normalizeDraft(draft: SplitDraft, pageCount: number): SplitDraft {
  const seenIds = new Set<string>();
  const documents = draft.documents.map((document) => {
    let id = document.id;
    if (!id || seenIds.has(id)) id = newSegmentId();
    seenIds.add(id);
    return {
      id,
      title: document.title,
      pages: uniqueSorted(document.pages, pageCount),
    };
  });
  return {
    documents,
    excluded_pages: uniqueSorted(draft.excluded_pages, pageCount),
  };
}

export function pageRuns(pages: number[]): Array<{ start: number; end: number; count: number }> {
  const ordered = [...new Set(pages)].sort((a, b) => a - b);
  if (!ordered.length) return [];
  const runs: Array<{ start: number; end: number; count: number }> = [];
  let start = ordered[0];
  let previous = ordered[0];
  for (const page of ordered.slice(1)) {
    if (page === previous + 1) {
      previous = page;
      continue;
    }
    runs.push({ start, end: previous, count: previous - start + 1 });
    start = page;
    previous = page;
  }
  runs.push({ start, end: previous, count: previous - start + 1 });
  return runs;
}

export function restoreExcludedPages(draft: SplitDraft, pages: Iterable<number>): SplitDraft {
  const target = new Set(pages);
  return {
    ...draft,
    excluded_pages: draft.excluded_pages.filter((page) => !target.has(page)),
  };
}

export function toPayload(draft: SplitDraft): SplitUpdatePayload {
  return {
    documents: draft.documents.map((document, index) => ({
      id: document.id,
      title: document.title.trim() || `Document ${index + 1}`,
      pages: [...document.pages],
    })),
    excluded_pages: [...draft.excluded_pages],
  };
}

export function analyzeSplit(draft: SplitDraft, pageCount: number): SplitAnalysis {
  const byPage = new Map<number, Segment[]>();
  for (const document of draft.documents) {
    for (const page of new Set(document.pages)) {
      if (page < 1 || page > pageCount) continue;
      const owners = byPage.get(page);
      if (owners) owners.push(document);
      else byPage.set(page, [document]);
    }
  }

  const excludedSet = new Set(
    draft.excluded_pages.filter((page) => page >= 1 && page <= pageCount),
  );
  const assigned = new Set(byPage.keys());
  const missingPages: number[] = [];
  const conflictSet = new Set<number>();
  for (let page = 1; page <= pageCount; page += 1) {
    if (!assigned.has(page) && !excludedSet.has(page)) missingPages.push(page);
    if (assigned.has(page) && excludedSet.has(page)) conflictSet.add(page);
  }

  const duplicateDetails: DuplicateDetail[] = [];
  for (const [page, documents] of [...byPage.entries()].sort((a, b) => a[0] - b[0])) {
    if (documents.length > 1) duplicateDetails.push({ page, documents });
  }
  const duplicateSet = new Set(duplicateDetails.map((entry) => entry.page));
  const emptyDocumentIds = draft.documents
    .filter((document) => document.pages.length === 0)
    .map((document) => document.id);

  const issues: string[] = [];
  if (!draft.documents.length) issues.push("No subdocuments have been defined.");
  if (missingPages.length) {
    issues.push(
      `${missingPages.length} ${missingPages.length === 1 ? "page is" : "pages are"} neither assigned nor excluded.`,
    );
  }
  if (duplicateSet.size) {
    issues.push(
      `${duplicateSet.size} ${duplicateSet.size === 1 ? "page belongs" : "pages belong"} to more than one subdocument.`,
    );
  }
  if (conflictSet.size) {
    issues.push(
      `${conflictSet.size} ${conflictSet.size === 1 ? "page is" : "pages are"} both excluded and assigned.`,
    );
  }
  if (emptyDocumentIds.length) {
    issues.push(
      `${emptyDocumentIds.length} ${emptyDocumentIds.length === 1 ? "subdocument contains" : "subdocuments contain"} no pages.`,
    );
  }

  const canExport =
    draft.documents.length > 0 &&
    missingPages.length === 0 &&
    duplicateSet.size === 0 &&
    conflictSet.size === 0 &&
    emptyDocumentIds.length === 0;

  const pagesForDocument = new Map<string, number[]>();
  for (const document of draft.documents) {
    pagesForDocument.set(
      document.id,
      [...document.pages].sort((a, b) => a - b),
    );
  }

  return {
    totalPages: pageCount,
    assignedCount: assigned.size,
    excludedCount: excludedSet.size,
    missingPages,
    duplicatePages: [...duplicateSet].sort((a, b) => a - b),
    duplicateDetails,
    conflictingPages: [...conflictSet].sort((a, b) => a - b),
    emptyDocumentIds,
    issues,
    canExport,
    byPage,
    excludedSet,
    missingSet: new Set(missingPages),
    duplicateSet,
    conflictSet,
    pagesForDocument,
  };
}

/** Remove pages from every document, optionally keeping one document intact. */
export function removePagesFromDocuments(
  draft: SplitDraft,
  pages: Iterable<number>,
  exceptDocumentId?: string,
): SplitDraft {
  const target = new Set(pages);
  return {
    ...draft,
    documents: draft.documents.map((document) =>
      document.id === exceptDocumentId
        ? document
        : { ...document, pages: document.pages.filter((page) => !target.has(page)) },
    ),
  };
}

export function assignPages(draft: SplitDraft, pages: number[], documentId: string): SplitDraft {
  const cleaned = removePagesFromDocuments(draft, pages);
  return {
    ...cleaned,
    excluded_pages: cleaned.excluded_pages.filter((page) => !pages.includes(page)),
    documents: cleaned.documents.map((document) =>
      document.id === documentId
        ? {
            ...document,
            pages: uniqueSorted([...document.pages, ...pages], Number.MAX_SAFE_INTEGER),
          }
        : document,
    ),
  };
}

export function assignPagesToNewDocument(
  draft: SplitDraft,
  pages: number[],
  title?: string,
): SplitDraft {
  const cleaned = removePagesFromDocuments(draft, pages);
  const document: Segment = {
    id: newSegmentId(),
    title: title || `Document ${cleaned.documents.length + 1}`,
    pages: uniqueSorted(pages, Number.MAX_SAFE_INTEGER),
  };
  return {
    ...cleaned,
    excluded_pages: cleaned.excluded_pages.filter((page) => !pages.includes(page)),
    documents: [...cleaned.documents, document],
  };
}

export function excludePages(draft: SplitDraft, pages: number[]): SplitDraft {
  const cleaned = removePagesFromDocuments(draft, pages);
  return {
    ...cleaned,
    excluded_pages: uniqueSorted([...cleaned.excluded_pages, ...pages], Number.MAX_SAFE_INTEGER),
  };
}

export function unassignPages(draft: SplitDraft, pages: number[]): SplitDraft {
  const target = new Set(pages);
  return {
    documents: draft.documents.map((document) => ({
      ...document,
      pages: document.pages.filter((page) => !target.has(page)),
    })),
    excluded_pages: draft.excluded_pages.filter((page) => !target.has(page)),
  };
}

export function addEmptyDocument(draft: SplitDraft): SplitDraft {
  return {
    ...draft,
    documents: [
      ...draft.documents,
      { id: newSegmentId(), title: `Document ${draft.documents.length + 1}`, pages: [] },
    ],
  };
}

export function updateDocumentTitle(
  draft: SplitDraft,
  documentId: string,
  title: string,
): SplitDraft {
  return {
    ...draft,
    documents: draft.documents.map((document) =>
      document.id === documentId ? { ...document, title } : document,
    ),
  };
}

export function mergeWithNext(draft: SplitDraft, documentId: string): SplitDraft {
  const index = draft.documents.findIndex((document) => document.id === documentId);
  if (index < 0 || index >= draft.documents.length - 1) return draft;
  const current = draft.documents[index];
  const next = draft.documents[index + 1];
  const merged: Segment = {
    ...current,
    pages: uniqueSorted([...current.pages, ...next.pages], Number.MAX_SAFE_INTEGER),
  };
  return {
    ...draft,
    documents: [...draft.documents.slice(0, index), merged, ...draft.documents.slice(index + 2)],
  };
}

export function moveDocument(draft: SplitDraft, documentId: string, direction: -1 | 1): SplitDraft {
  const index = draft.documents.findIndex((document) => document.id === documentId);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= draft.documents.length) return draft;
  const documents = [...draft.documents];
  [documents[index], documents[target]] = [documents[target], documents[index]];
  return { ...draft, documents };
}

/** Delete a subdocument but keep its pages unassigned (missing) for review. */
export function deleteDocument(draft: SplitDraft, documentId: string): SplitDraft {
  return { ...draft, documents: draft.documents.filter((document) => document.id !== documentId) };
}

export function splitDocumentAt(draft: SplitDraft, documentId: string, page: number): SplitDraft {
  const index = draft.documents.findIndex((document) => document.id === documentId);
  if (index < 0) return draft;
  const source = draft.documents[index];
  const sorted = [...source.pages].sort((a, b) => a - b);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (page <= first || page > last) return draft;

  const before = sorted.filter((item) => item < page);
  const after = sorted.filter((item) => item >= page);
  const next: Segment = {
    id: newSegmentId(),
    title: `${source.title || `Document ${index + 1}`} (2)`,
    pages: after,
  };
  const documents = [...draft.documents];
  documents.splice(index, 1, { ...source, pages: before }, next);
  return { ...draft, documents };
}

/** Extract the first page of a document into a new document placed before it. */
export function extractFirstPage(draft: SplitDraft, documentId: string): SplitDraft {
  const index = draft.documents.findIndex((document) => document.id === documentId);
  if (index < 0) return draft;
  const source = draft.documents[index];
  const sorted = [...source.pages].sort((a, b) => a - b);
  if (sorted.length < 2) return draft;
  const [first, ...rest] = sorted;
  const extracted: Segment = {
    id: newSegmentId(),
    title: `${source.title || `Document ${index + 1}`} (cover)`,
    pages: [first],
  };
  const documents = [...draft.documents];
  documents.splice(index, 1, extracted, { ...source, pages: rest });
  return { ...draft, documents };
}
