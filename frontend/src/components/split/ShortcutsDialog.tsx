import type { ReactNode } from "react";
import { Keyboard } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";

interface ShortcutsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ShortcutsDialog({ open, onOpenChange }: ShortcutsDialogProps) {
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Splitter shortcuts"
      description="Ways to select pages, preview them, and apply actions in the page grid."
      icon={
        <span className="grid size-10 place-items-center rounded-full border border-[#a8d8cf] bg-accent-soft text-accent">
          <Keyboard className="size-5" />
        </span>
      }
      footer={
        <Button variant="primary" onClick={() => onOpenChange(false)}>
          Done
        </Button>
      }
    >
      <div className="space-y-5 px-5 py-5">
        <section>
          <SectionTitle>Selecting pages</SectionTitle>
          <div className="space-y-1">
            <ShortcutRow keys={<Kbd>Click</Kbd>}>
              Preview a page when nothing is selected.
            </ShortcutRow>
            <ShortcutRow keys={<Kbd>Click</Kbd>}>
              Toggle a page once any page is selected.
            </ShortcutRow>
            <ShortcutRow
              keys={
                <>
                  <Kbd>⌘</Kbd> / <Kbd>Ctrl</Kbd> + <Kbd>Click</Kbd>
                </>
              }
            >
              Toggle a page and start a selection.
            </ShortcutRow>
            <ShortcutRow
              keys={
                <>
                  <Kbd>Shift</Kbd> + <Kbd>Click</Kbd>
                </>
              }
            >
              Select the range from the last toggled page to this page.
            </ShortcutRow>
            <ShortcutRow keys="Hover the check box">
              Select or deselect a page from its top-right corner.
            </ShortcutRow>
            <ShortcutRow keys="Long-press">Touch or pen: toggle a page.</ShortcutRow>
            <ShortcutRow keys={<Kbd>Esc</Kbd>}>Clear the whole selection.</ShortcutRow>
          </div>
        </section>

        <section>
          <SectionTitle>Previewing and actions</SectionTitle>
          <div className="space-y-1">
            <ShortcutRow keys="Hover expand icon">
              In selection mode, preview a page from its top-left corner without changing the
              selection.
            </ShortcutRow>
            <ShortcutRow keys={<Kbd>Right-click</Kbd>}>
              Page actions: assign, move, exclude or restore, unassign, and rotate.
            </ShortcutRow>
            <ShortcutRow keys="Drag pages">
              Drag selected cards onto a subdocument in the panel to assign them there.
            </ShortcutRow>
            <ShortcutRow
              keys={
                <>
                  <Kbd>Ctrl</Kbd> + scroll / pinch
                </>
              }
            >
              Resize the page cards.
            </ShortcutRow>
            <ShortcutRow keys={<Kbd>?</Kbd>}>Open this shortcut list.</ShortcutRow>
          </div>
        </section>
      </div>
    </Modal>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">
      {children}
    </h3>
  );
}

function ShortcutRow({ keys, children }: { keys: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-baseline gap-3 rounded-md px-1.5 py-1.5 even:bg-surface-muted">
      <span className="flex w-44 shrink-0 flex-wrap items-center gap-1 text-[11px] font-medium text-ink">
        {keys}
      </span>
      <span className="min-w-0 flex-1 text-[11.5px] leading-5 text-ink-soft">{children}</span>
    </div>
  );
}

function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex items-center rounded border border-line bg-surface px-1.5 py-px font-sans text-[10px] font-semibold text-ink-soft shadow-[0_1px_0_rgb(60_50_30/0.12)]">
      {children}
    </kbd>
  );
}
