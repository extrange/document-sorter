import { createContext, useContext } from "react";
import type { DocumentDetail } from "@/api/types";

export interface DocumentWorkspaceContextValue {
  registerFlush: (handler: (() => Promise<boolean>) | null) => void;
  flush: () => Promise<boolean>;
  document: DocumentDetail | null;
}

export const DocumentWorkspaceContext = createContext<DocumentWorkspaceContextValue | null>(null);

export function useDocumentWorkspace(): DocumentWorkspaceContextValue | null {
  return useContext(DocumentWorkspaceContext);
}
