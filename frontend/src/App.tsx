import { useEffect } from "react";
import { Link, Navigate, Route, Routes, useLocation, useParams } from "react-router-dom";
import { ArrowLeft, FileQuestion, LoaderCircle } from "lucide-react";
import { useDocument } from "@/api/hooks";
import { DocumentLayout } from "@/components/layout/DocumentLayout";
import { TopBar } from "@/components/layout/TopBar";
import { Button } from "@/components/ui/Button";
import { LibraryPage } from "@/pages/LibraryPage";
import { OcrPage } from "@/pages/OcrPage";
import { ReviewPage } from "@/pages/ReviewPage";
import { SplitPage } from "@/pages/SplitPage";

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [pathname]);
  return null;
}

function DocumentEntry() {
  const { id = "" } = useParams<{ id: string }>();
  const query = useDocument(id);
  if (!query.data) {
    return (
      <div className="flex items-center justify-center gap-2 py-20 text-ink-faint">
        <LoaderCircle className="size-4 animate-spin" />
        <span className="text-xs">Choosing the next step…</span>
      </div>
    );
  }
  const target =
    query.data.ocr.status === "done" ? `/documents/${id}/split` : `/documents/${id}/ocr`;
  return <Navigate to={target} replace />;
}

function NotFoundPage() {
  return (
    <div className="min-h-screen bg-paper">
      <TopBar />
      <main className="mx-auto max-w-xl px-6 py-20 text-center">
        <div className="mx-auto grid size-14 place-items-center rounded-2xl border border-line bg-surface text-ink-faint shadow-card">
          <FileQuestion className="size-6" />
        </div>
        <p className="mt-5 text-[10px] font-semibold uppercase tracking-[0.2em] text-ink-faint">
          404 · page not found
        </p>
        <h1 className="mt-1 font-display text-3xl text-ink">This page isn’t in the folder</h1>
        <p className="mt-2 text-[13px] leading-6 text-ink-soft">
          The link may be mistyped, or the document may have been deleted from the library.
        </p>
        <Link to="/" className="mt-6 inline-block">
          <Button variant="primary">
            <ArrowLeft className="size-4" />
            Back to library
          </Button>
        </Link>
      </main>
    </div>
  );
}

export default function App() {
  return (
    <>
      <ScrollToTop />
      <Routes>
        <Route path="/" element={<LibraryPage />} />
        <Route path="/documents/:id" element={<DocumentLayout />}>
          <Route index element={<DocumentEntry />} />
          <Route path="ocr" element={<OcrPage />} />
          <Route path="split" element={<SplitPage />} />
          <Route path="review" element={<ReviewPage />} />
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </>
  );
}
