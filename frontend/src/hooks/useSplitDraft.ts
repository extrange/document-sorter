import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, getErrorMessage } from "@/api/client";
import { queryKeys } from "@/api/hooks";
import type { DocumentDetail, SplitDraft } from "@/api/types";
import { fromDetail, normalizeDraft, toPayload } from "@/lib/split";

export type SplitSaveStatus = "idle" | "saving" | "saved" | "error";

export interface UseSplitDraftResult {
  split: SplitDraft | null;
  saveStatus: SplitSaveStatus;
  saveError: string | null;
  update: (updater: (draft: SplitDraft) => SplitDraft) => void;
  replaceFromServer: (detail: DocumentDetail) => void;
  flush: () => Promise<boolean>;
  retry: () => void;
}

const SAVE_DELAY_MS = 300;

/**
 * Keeps split edits local for instant feedback and queues debounced PUTs.
 * Saves are strictly sequential: edits made while a request is in flight are
 * coalesced and sent once the current request finishes.
 */
export function useSplitDraft(detail: DocumentDetail | undefined): UseSplitDraftResult {
  const queryClient = useQueryClient();
  const [split, setSplit] = useState<SplitDraft | null>(null);
  const [saveStatus, setSaveStatus] = useState<SplitSaveStatus>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);

  const splitRef = useRef<SplitDraft | null>(null);
  const pendingRef = useRef<SplitDraft | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightRef = useRef(false);
  const waitersRef = useRef<Array<(ok: boolean) => void>>([]);
  const mountedRef = useRef(true);
  const lastErrorRef = useRef(false);
  const hydratedIdRef = useRef<string | null>(null);

  const documentId = detail?.id;
  const pageCount = detail?.page_count ?? 0;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const runLoop = useCallback(async (): Promise<boolean> => {
    if (!documentId) return false;
    if (inFlightRef.current) {
      return new Promise<boolean>((resolve) => waitersRef.current.push(resolve));
    }
    inFlightRef.current = true;
    lastErrorRef.current = false;
    let ok = true;
    if (mountedRef.current) {
      setSaveStatus("saving");
      setSaveError(null);
    }

    try {
      while (pendingRef.current) {
        const draft = pendingRef.current;
        pendingRef.current = null;
        try {
          const result = await api.updateSplit(documentId, toPayload(draft));
          if (!pendingRef.current) {
            queryClient.setQueryData(queryKeys.detail(documentId), result);
          }
        } catch (error) {
          ok = false;
          lastErrorRef.current = true;
          pendingRef.current = null;
          if (mountedRef.current) {
            setSaveStatus("error");
            setSaveError(getErrorMessage(error));
          }
          break;
        }
      }
      if (ok && mountedRef.current) {
        setSaveStatus("saved");
      }
    } finally {
      inFlightRef.current = false;
      const waiters = waitersRef.current.splice(0);
      for (const resolve of waiters) resolve(ok);
    }
    return ok;
  }, [documentId, queryClient]);

  useEffect(() => {
    if (!detail) return;
    if (hydratedIdRef.current === detail.id) return;
    hydratedIdRef.current = detail.id;
    const next = normalizeDraft(fromDetail(detail), detail.page_count);
    splitRef.current = next;
    pendingRef.current = null;
    lastErrorRef.current = false;
    setSplit(next);
    setSaveStatus("saved");
    setSaveError(null);
  }, [detail]);

  const update = useCallback(
    (updater: (draft: SplitDraft) => SplitDraft) => {
      const current = splitRef.current;
      if (!current) return;
      const next = normalizeDraft(updater(current), pageCount);
      splitRef.current = next;
      setSplit(next);
      pendingRef.current = next;
      lastErrorRef.current = false;
      if (mountedRef.current) {
        setSaveStatus("saving");
        setSaveError(null);
      }
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        void runLoop();
      }, SAVE_DELAY_MS);
    },
    [pageCount, runLoop],
  );

  const flush = useCallback(async (): Promise<boolean> => {
    if (!documentId) return false;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (!pendingRef.current && lastErrorRef.current && splitRef.current) {
      pendingRef.current = splitRef.current;
    }
    if (!pendingRef.current && !inFlightRef.current) {
      return !lastErrorRef.current;
    }
    return runLoop();
  }, [documentId, runLoop]);

  const retry = useCallback(() => {
    if (!splitRef.current) return;
    pendingRef.current = splitRef.current;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    void runLoop();
  }, [runLoop]);

  const replaceFromServer = useCallback(
    (nextDetail: DocumentDetail) => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      pendingRef.current = null;
      lastErrorRef.current = false;
      const next = normalizeDraft(fromDetail(nextDetail), nextDetail.page_count);
      splitRef.current = next;
      setSplit(next);
      setSaveStatus("saved");
      setSaveError(null);
      queryClient.setQueryData(queryKeys.detail(nextDetail.id), nextDetail);
    },
    [queryClient],
  );

  return { split, saveStatus, saveError, update, replaceFromServer, flush, retry };
}
