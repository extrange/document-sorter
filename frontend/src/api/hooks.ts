import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { DocumentDetail, PageRotationMode } from "@/api/types";

export const queryKeys = {
  health: ["health"] as const,
  documents: ["documents"] as const,
  list: ["documents", "list"] as const,
  detail: (id: string) => ["documents", "detail", id] as const,
  splitYaml: (id: string) => ["documents", "yaml", id] as const,
  pageText: (id: string, page: number, version: string) =>
    ["documents", id, "page-text", page, version] as const,
  pageTexts: (id: string) => ["documents", id, "page-text"] as const,
};

export function useHealth() {
  return useQuery({
    queryKey: queryKeys.health,
    queryFn: ({ signal }) => api.health(signal),
    staleTime: 5 * 60_000,
    retry: 1,
  });
}

export function useDocuments() {
  return useQuery({
    queryKey: queryKeys.list,
    queryFn: ({ signal }) => api.listDocuments(signal),
    staleTime: 4_000,
    refetchInterval: (query) => {
      const documents = query.state.data;
      if (!documents) return false;
      return documents.some(
        (document) => document.ocr.status === "queued" || document.ocr.status === "running",
      )
        ? 2_000
        : false;
    },
  });
}

export function useSplitYaml(id: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.splitYaml(id),
    queryFn: ({ signal }) => api.getSplitYaml(id, signal),
    enabled,
    staleTime: 0,
  });
}

export function usePageText(id: string, page: number, version: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.pageText(id, page, version),
    queryFn: ({ signal }) => api.getPageText(id, page, signal),
    enabled: enabled && Boolean(id) && page > 0,
    staleTime: 0,
    retry: false,
  });
}

export function useDocument(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.detail(id ?? ""),
    queryFn: ({ signal }) => api.getDocument(id as string, signal),
    enabled: Boolean(id),
    staleTime: 0,
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!data) return false;
      if (data.ocr.status === "queued" || data.ocr.status === "running") return 1_000;
      return data.page_ocr?.pending_pages.length ? 1_000 : false;
    },
  });
}

function useDocumentMutation<TVariables>(
  mutationFn: (variables: TVariables) => Promise<DocumentDetail>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (document) => {
      queryClient.setQueryData(queryKeys.detail(document.id), document);
      void queryClient.invalidateQueries({ queryKey: queryKeys.list });
      void queryClient.invalidateQueries({ queryKey: queryKeys.pageTexts(document.id) });
    },
  });
}

export function useStartOcr() {
  return useDocumentMutation(({ id, force }: { id: string; force: boolean }) =>
    api.startOcr(id, force),
  );
}

export function useCancelOcr() {
  return useDocumentMutation(({ id }: { id: string }) => api.cancelOcr(id));
}

export function useSetPageRotation() {
  return useDocumentMutation(
    ({ id, page, rotation }: { id: string; page: number; rotation: number }) =>
      api.setPageRotation(id, page, rotation),
  );
}

export function useRotatePages() {
  return useDocumentMutation(
    ({ id, pages, mode }: { id: string; pages: number[]; mode: PageRotationMode }) =>
      api.rotatePages(id, pages, mode),
  );
}

export function useRetryPageOcr() {
  return useDocumentMutation(({ id, page }: { id: string; page: number }) =>
    api.retryPageOcr(id, page),
  );
}

export function useDeleteDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteDocument(id),
    onSuccess: (_result, id) => {
      queryClient.removeQueries({ queryKey: queryKeys.detail(id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.list });
    },
  });
}
