import { useCallback, useMemo, useRef } from "react";
import { Navigate, Outlet, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, LoaderCircle } from "lucide-react";
import { getErrorMessage } from "@/api/client";
import { useDocument } from "@/api/hooks";
import { DocumentWorkspaceContext } from "@/components/layout/DocumentContext";
import { TopBar } from "@/components/layout/TopBar";
import { Button } from "@/components/ui/Button";
import { ErrorState } from "@/components/ui/StatePanels";

export function DocumentLayout() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const query = useDocument(id);
  const flushRef = useRef<(() => Promise<boolean>) | null>(null);

  const registerFlush = useCallback((handler: (() => Promise<boolean>) | null) => {
    flushRef.current = handler;
  }, []);

  const flush = useCallback(async () => {
    if (!flushRef.current) return true;
    return flushRef.current();
  }, []);

  const contextValue = useMemo(
    () => ({ registerFlush, flush, document: query.data ?? null }),
    [registerFlush, flush, query.data],
  );

  if (!id) {
    return <Navigate to="/" replace />;
  }

  if (query.isPending) {
    return (
      <div className="min-h-screen bg-paper">
        <TopBar />
        <div className="mx-auto max-w-[1280px] px-6 py-10">
          <div className="flex flex-col items-center gap-3 text-ink-faint">
            <LoaderCircle className="size-5 animate-spin" />
            <p className="text-xs">Opening document…</p>
          </div>
        </div>
      </div>
    );
  }

  if (query.isError || !query.data) {
    const message = query.error
      ? getErrorMessage(query.error)
      : "This document could not be found. It may have been deleted.";
    return (
      <div className="min-h-screen bg-paper">
        <TopBar />
        <div className="mx-auto max-w-3xl px-6 py-16">
          <ErrorState
            title="Document unavailable"
            message={message}
            onRetry={() => void query.refetch()}
          />
          <div className="mt-4 text-center">
            <Button variant="ghost" onClick={() => navigate("/")}>
              <ArrowLeft className="size-4" />
              Back to library
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <DocumentWorkspaceContext.Provider value={contextValue}>
      <div className="min-h-screen bg-paper">
        <TopBar />
        <main>
          <Outlet />
        </main>
      </div>
    </DocumentWorkspaceContext.Provider>
  );
}
