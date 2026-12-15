import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { Segment } from "@/api/types";
import { DocumentSidebar } from "@/components/split/DocumentSidebar";
import type { SplitAnalysis } from "@/lib/split";

interface DocumentDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  documentId: string;
  documents: Segment[];
  analysis: SplitAnalysis;
  imageVersion?: string;
  selectedDocumentId?: string;
  activeDocumentId?: string | null;
  focusDocumentId?: string | null;
  focusToken?: number;
  syncDocumentId?: string | null;
  syncToken?: number;
  onListScrollSettled?: (documentId: string) => void;
  onSelectDocument: (documentId: string) => void;
  onAdd: () => void;
  onRename: (documentId: string, title: string) => void;
  onMerge: (documentId: string) => void;
  onMove: (documentId: string, direction: -1 | 1) => void;
  onDelete: (document: Segment) => void;
  onSplitFirst: (documentId: string) => void;
}

/**
 * Narrow-screen subdocument drawer. It overlays the workspace below the top
 * bar so the 543-page grid keeps its layout and scroll position.
 */
export function DocumentDrawer({
  open,
  onOpenChange,
  documentId,
  documents,
  analysis,
  imageVersion,
  selectedDocumentId,
  activeDocumentId,
  focusDocumentId,
  focusToken,
  syncDocumentId,
  syncToken,
  onListScrollSettled,
  onSelectDocument,
  onAdd,
  onRename,
  onMerge,
  onMove,
  onDelete,
  onSplitFirst,
}: DocumentDrawerProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay fixed inset-x-0 bottom-0 top-14 z-50 bg-[#1b211d]/40 backdrop-blur-[1px] xl:hidden" />
        <Dialog.Content className="drawer-content fixed bottom-0 left-0 top-14 z-50 flex w-[min(360px,88vw)] flex-col border-r border-line bg-paper shadow-lift focus:outline-none xl:hidden">
          <div className="flex items-start justify-between gap-3 border-b border-line bg-surface px-4 py-3">
            <div>
              <Dialog.Title className="font-display text-lg font-semibold text-ink">
                Subdocuments
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-[10.5px] leading-4 text-ink-soft">
                {documents.length} document{documents.length === 1 ? "" : "s"} in this split. Pick
                one to filter the page grid.
              </Dialog.Description>
            </div>
            <Dialog.Close
              className="grid size-8 shrink-0 place-items-center rounded-md border border-line bg-surface text-ink-soft transition-colors hover:bg-paper-deep hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              aria-label="Close subdocuments"
            >
              <X className="size-4" />
            </Dialog.Close>
          </div>

          <div className="min-h-0 flex-1 overflow-hidden px-3 py-3">
            <DocumentSidebar
              documentId={documentId}
              documents={documents}
              analysis={analysis}
              imageVersion={imageVersion}
              selectedDocumentId={selectedDocumentId}
              activeDocumentId={activeDocumentId}
              focusDocumentId={focusDocumentId}
              focusToken={focusToken}
              syncDocumentId={syncDocumentId}
              syncToken={syncToken}
              onListScrollSettled={onListScrollSettled}
              showHeader={false}
              onSelectDocument={(nextId) => {
                onSelectDocument(nextId);
                onOpenChange(false);
              }}
              onAdd={onAdd}
              onRename={onRename}
              onMerge={onMerge}
              onMove={onMove}
              onDelete={onDelete}
              onSplitFirst={onSplitFirst}
            />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
