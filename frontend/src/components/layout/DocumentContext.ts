import { createContext, useContext } from "react";

export interface DocumentWorkspaceContextValue {
  registerFlush: (handler: (() => Promise<boolean>) | null) => void;
  flush: () => Promise<boolean>;
}

export const DocumentWorkspaceContext = createContext<DocumentWorkspaceContextValue | null>(null);

export function useDocumentWorkspace(): DocumentWorkspaceContextValue | null {
  return useContext(DocumentWorkspaceContext);
}
