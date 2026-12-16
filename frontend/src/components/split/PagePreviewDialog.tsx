import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  Boxes,
  ChevronLeft,
  ChevronRight,
  FileWarning,
  LoaderCircle,
  RotateCcw,
  RotateCw,
  ScanText,
  Undo2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  getErrorMessage,
  previewDetailUrl,
  previewUrl,
  type PreviewDetailRect,
} from "@/api/client";
import { usePageText } from "@/api/hooks";
import type { PageText } from "@/api/types";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { clamp, cn } from "@/lib/utils";

const ZOOM_LEVELS = [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8];
const PREVIEW_PADDING = 12;
const WHEEL_ZOOM_THRESHOLD = 24;

interface PagePreviewDialogProps {
  documentId: string;
  filename: string;
  page: number | null;
  pageCount: number;
  imageVersion: string;
  documentVersion: string;
  rotation: number;
  rotating?: boolean;
  ocrPending?: boolean;
  ocrError?: string | null;
  onPageChange: (page: number) => void;
  onRotate: (rotation: number) => void;
  onRetryOcr?: () => void;
  onClose: () => void;
}

export function PagePreviewDialog({
  documentId,
  filename,
  page,
  pageCount,
  imageVersion,
  documentVersion,
  rotation,
  rotating = false,
  ocrPending = false,
  ocrError = null,
  onPageChange,
  onRotate,
  onRetryOcr,
  onClose,
}: PagePreviewDialogProps) {
  const open = page != null;
  const [showBoxes, setShowBoxes] = useState(false);
  const [hover, setHover] = useState<{
    page: number | null;
    line: number | null;
    source: "image" | "text" | null;
  }>({ page: null, line: null, source: null });
  const hoveredLine = hover.page === page ? hover.line : null;
  const hoverSource = hover.page === page ? hover.source : null;
  const textEnabled = open && !ocrPending && !ocrError;
  const textQuery = usePageText(documentId, page ?? 1, documentVersion, textEnabled);
  const pageText = textEnabled ? (textQuery.data ?? null) : null;
  const clearHoverFrom = (source: "image" | "text") => {
    setHover((current) =>
      current.source === source ? { page, line: null, source: null } : current,
    );
  };
  const hasBoxes = Boolean(
    pageText &&
    pageText.image_width > 0 &&
    pageText.image_height > 0 &&
    pageText.lines.some((line) => line.box.length === 4),
  );

  useEffect(() => {
    if (page == null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft" && page > 1) {
        event.preventDefault();
        onPageChange(page - 1);
      } else if (event.key === "ArrowRight" && page < pageCount) {
        event.preventDefault();
        onPageChange(page + 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [page, pageCount, onPageChange]);

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={`Page ${page ?? ""}`}
      description={`${filename} · use ← and → for pages · scroll to zoom · drag to pan`}
      className="max-w-6xl"
      contentClassName="overflow-y-auto bg-[#e9e4d8] p-0"
      footer={
        <>
          <span className="mr-auto text-[10.5px] tabular-nums text-ink-faint">
            {page ? page.toLocaleString() : 0} / {pageCount.toLocaleString()}
          </span>
          <Button
            variant="secondary"
            size="sm"
            disabled={!page || page <= 1}
            onClick={() => page && onPageChange(clamp(page - 1, 1, pageCount))}
          >
            <ChevronLeft className="size-4" />
            Previous
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={!page || page >= pageCount}
            onClick={() => page && onPageChange(clamp(page + 1, 1, pageCount))}
          >
            Next
            <ChevronRight className="size-4" />
          </Button>
          <Button variant="primary" size="sm" onClick={onClose}>
            Done
          </Button>
        </>
      }
    >
      <div className="grid md:grid-cols-[minmax(0,1fr)_340px] lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="flex min-h-[320px] items-center justify-center p-4 sm:p-6">
          {page ? (
            <PreviewImage
              key={`${documentId}-${page}`}
              documentId={documentId}
              page={page}
              imageVersion={imageVersion}
              rotation={rotation}
              rotating={rotating}
              ocrPending={ocrPending}
              ocrError={ocrError}
              pageText={pageText}
              showBoxes={showBoxes}
              hoveredLine={hoveredLine}
              onHoverLine={(line) =>
                setHover(
                  line == null
                    ? (current) =>
                        current.source === "image" ? { page, line: null, source: null } : current
                    : { page, line, source: "image" },
                )
              }
              onHoverEnd={() => clearHoverFrom("image")}
              onRotate={onRotate}
              onRetryOcr={onRetryOcr}
            />
          ) : null}
        </div>

        <OcrTextPanel
          page={page}
          pending={ocrPending}
          error={ocrError}
          data={pageText}
          loading={textEnabled && textQuery.isPending}
          queryError={textEnabled && textQuery.isError ? getErrorMessage(textQuery.error) : null}
          hasBoxes={hasBoxes}
          showBoxes={showBoxes}
          hoveredLine={hoveredLine}
          hoverSource={hoverSource}
          onShowBoxesChange={setShowBoxes}
          onHoverLine={(line) =>
            setHover(
              line == null
                ? (current) =>
                    current.source === "text" ? { page, line: null, source: null } : current
                : { page, line, source: "text" },
            )
          }
          onHoverEnd={() => clearHoverFrom("text")}
          onRetryQuery={() => void textQuery.refetch()}
          onRetryOcr={onRetryOcr}
        />
      </div>
    </Modal>
  );
}

function PreviewImage({
  documentId,
  page,
  imageVersion,
  rotation,
  rotating,
  ocrPending,
  ocrError,
  pageText,
  showBoxes,
  hoveredLine,
  onHoverLine,
  onHoverEnd,
  onRotate,
  onRetryOcr,
}: {
  documentId: string;
  page: number;
  imageVersion: string;
  rotation: number;
  rotating: boolean;
  ocrPending: boolean;
  ocrError: string | null;
  pageText: PageText | null;
  showBoxes: boolean;
  hoveredLine: number | null;
  onHoverLine: (line: number | null) => void;
  onHoverEnd: () => void;
  onRotate: (rotation: number) => void;
  onRetryOcr?: () => void;
}) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null);
  // High-resolution viewport crop fetched when the display size (zoom × DPR)
  // exceeds the base preview's pixel width; the base image stays underneath.
  const [detail, setDetail] = useState<{
    key: number;
    rect: PreviewDetailRect;
    src: string;
  } | null>(null);
  const [pendingDetail, setPendingDetail] = useState<{
    key: number;
    rect: PreviewDetailRect;
    src: string;
  } | null>(null);
  const detailTokenRef = useRef(0);
  const detailTimerRef = useRef<number | null>(null);
  const [layout, setLayout] = useState({ width: 0, maxHeight: 0 });
  const [zoom, setZoom] = useState(1);
  const [panning, setPanning] = useState(false);
  const [pendingRotation, setPendingRotation] = useState<"left" | "right" | "reset" | null>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const pendingAnchorRef = useRef<{
    relX: number;
    relY: number;
    x: number;
    y: number;
  } | null>(null);
  const panRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);
  const wheelAccumulatorRef = useRef(0);
  const wheelDirectionRef = useRef(0);

  const rotationBusy = rotating || ocrPending || pendingRotation !== null;

  useEffect(() => {
    if (!pendingRotation || rotating || ocrPending) return;
    const timer = window.setTimeout(() => setPendingRotation(null), 1200);
    return () => window.clearTimeout(timer);
  }, [pendingRotation, rotating, ocrPending]);

  const handleRotate = (action: "left" | "right" | "reset", nextRotation: number) => {
    if (rotationBusy) return;
    setPendingRotation(action);
    onRotate(nextRotation);
  };

  useEffect(() => {
    if (failed) return;
    const viewport = viewportRef.current;
    if (!viewport) return;
    const update = () => {
      const width = viewport.getBoundingClientRect().width;
      const parsedMaxHeight = Number.parseFloat(getComputedStyle(viewport).maxHeight);
      const maxHeight = Number.isFinite(parsedMaxHeight) ? parsedMaxHeight : 0;
      if (width <= 0 || maxHeight <= 0) return;
      setLayout((current) =>
        Math.abs(current.width - width) < 0.5 && Math.abs(current.maxHeight - maxHeight) < 0.5
          ? current
          : { width, maxHeight },
      );
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(viewport);
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [failed]);

  const fitSize = useMemo(() => {
    if (!naturalSize || layout.width <= 0 || layout.maxHeight <= 0) return null;
    return fitPreviewSize(
      naturalSize,
      layout.width - PREVIEW_PADDING * 2,
      layout.maxHeight - PREVIEW_PADDING * 2,
    );
  }, [naturalSize, layout]);
  const fitWidth = fitSize?.width ?? 0;
  const fitHeight = fitSize?.height ?? 0;
  const displayWidth = fitWidth * zoom;
  const displayHeight = fitHeight * zoom;

  const applyZoom = useCallback((nextZoom: number, anchor?: { x: number; y: number }) => {
    const viewport = viewportRef.current;
    const image = imageRef.current;
    if (viewport && image) {
      const imageRect = image.getBoundingClientRect();
      const viewportRect = viewport.getBoundingClientRect();
      const x = anchor?.x ?? viewportRect.left + viewportRect.width / 2;
      const y = anchor?.y ?? viewportRect.top + viewportRect.height / 2;
      if (imageRect.width > 0 && imageRect.height > 0) {
        pendingAnchorRef.current = {
          relX: (x - imageRect.left) / imageRect.width,
          relY: (y - imageRect.top) / imageRect.height,
          x,
          y,
        };
      }
    }
    setZoom(nextZoom);
  }, []);

  useLayoutEffect(() => {
    const anchor = pendingAnchorRef.current;
    if (!anchor || displayWidth <= 0 || displayHeight <= 0) return;
    pendingAnchorRef.current = null;
    const viewport = viewportRef.current;
    const image = imageRef.current;
    if (!viewport || !image) return;
    const imageRect = image.getBoundingClientRect();
    const targetX = imageRect.left + anchor.relX * imageRect.width;
    const targetY = imageRect.top + anchor.relY * imageRect.height;
    viewport.scrollLeft += targetX - anchor.x;
    viewport.scrollTop += targetY - anchor.y;
  }, [displayWidth, displayHeight]);

  useEffect(() => {
    if (failed) return;
    const viewport = viewportRef.current;
    if (!viewport) return;
    const onWheel = (event: WheelEvent) => {
      if (event.deltaY === 0) return;
      event.preventDefault();
      const direction = event.deltaY < 0 ? 1 : -1;
      if (wheelDirectionRef.current !== direction) {
        wheelDirectionRef.current = direction;
        wheelAccumulatorRef.current = 0;
      }
      const delta =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? event.deltaY * 16
          : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? event.deltaY * 400
            : event.deltaY;
      wheelAccumulatorRef.current += Math.abs(delta);
      if (wheelAccumulatorRef.current < WHEEL_ZOOM_THRESHOLD) return;
      wheelAccumulatorRef.current = 0;
      const next = stepZoom(zoom, direction);
      if (next === zoom) return;
      applyZoom(next, { x: event.clientX, y: event.clientY });
    };
    viewport.addEventListener("wheel", onWheel, { passive: false });
    return () => viewport.removeEventListener("wheel", onWheel);
  }, [zoom, applyZoom, failed]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (zoom <= 1 || event.button !== 0) return;
    const viewport = viewportRef.current;
    if (!viewport) return;
    const viewportRect = viewport.getBoundingClientRect();
    if (
      event.clientX > viewportRect.left + viewport.clientWidth ||
      event.clientY > viewportRect.top + viewport.clientHeight
    ) {
      return;
    }
    panRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      scrollLeft: viewport.scrollLeft,
      scrollTop: viewport.scrollTop,
    };
    setPanning(true);
    onHoverEnd();
    try {
      viewport.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is unavailable for synthetic or already-released pointers.
    }
    event.preventDefault();
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pan = panRef.current;
    if (!pan || pan.pointerId !== event.pointerId) return;
    const viewport = viewportRef.current;
    if (!viewport) return;
    viewport.scrollLeft = pan.scrollLeft - (event.clientX - pan.startX);
    viewport.scrollTop = pan.scrollTop - (event.clientY - pan.startY);
    event.preventDefault();
  };

  const stopPan = () => {
    if (!panRef.current) return;
    panRef.current = null;
    setPanning(false);
  };

  const endPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pan = panRef.current;
    if (!pan || pan.pointerId !== event.pointerId) return;
    stopPan();
    const viewport = viewportRef.current;
    if (viewport?.hasPointerCapture(event.pointerId)) {
      viewport.releasePointerCapture(event.pointerId);
    }
  };

  const handleMouseMove = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (panRef.current || !loaded || !pageText || !imageRef.current) return;
    const line = lineAtPoint(
      pageText,
      imageRef.current.getBoundingClientRect(),
      event.clientX,
      event.clientY,
    );
    if (line !== hoveredLine) onHoverLine(line);
  };

  const canZoomIn = stepZoom(zoom, 1) !== zoom;
  const canZoomOut = stepZoom(zoom, -1) !== zoom;
  const zoomIn = () => {
    if (canZoomIn) applyZoom(stepZoom(zoom, 1));
  };
  const zoomOut = () => {
    if (canZoomOut) applyZoom(stepZoom(zoom, -1));
  };
  const resetZoom = () => {
    if (zoom !== 1) applyZoom(1);
  };

  const detailSrcRef = useRef<string | null>(null);
  const pendingSrcRef = useRef<string | null>(null);

  const clearDetail = useCallback(() => {
    detailSrcRef.current = null;
    pendingSrcRef.current = null;
    setDetail(null);
    setPendingDetail(null);
  }, []);

  const scheduleDetail = useCallback(() => {
    if (!loaded || !naturalSize) return;
    const viewport = viewportRef.current;
    const image = imageRef.current;
    if (!viewport || !image) return;
    const viewportRect = viewport.getBoundingClientRect();
    const imageRect = image.getBoundingClientRect();
    if (imageRect.width <= 0 || imageRect.height <= 0) return;
    const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
    let x0 = clamp01(
      (Math.max(viewportRect.left, imageRect.left) - imageRect.left) / imageRect.width,
    );
    let x1 = clamp01(
      (Math.min(viewportRect.right, imageRect.right) - imageRect.left) / imageRect.width,
    );
    let y0 = clamp01(
      (Math.max(viewportRect.top, imageRect.top) - imageRect.top) / imageRect.height,
    );
    let y1 = clamp01(
      (Math.min(viewportRect.bottom, imageRect.bottom) - imageRect.top) / imageRect.height,
    );
    if (x1 <= x0 || y1 <= y0) return;
    // Pad the crop so small pans/zooms do not immediately re-render.
    const padX = (x1 - x0) * 0.25;
    const padY = (y1 - y0) * 0.25;
    x0 = clamp01(x0 - padX);
    x1 = clamp01(x1 + padX);
    y0 = clamp01(y0 - padY);
    y1 = clamp01(y1 + padY);
    const neededWidth = (x1 - x0) * imageRect.width * (window.devicePixelRatio || 1);
    if (neededWidth <= naturalSize.width * 1.02) {
      clearDetail();
      return;
    }
    const targetWidth = Math.min(4096, Math.ceil(neededWidth));
    const rect = { x0, y0, x1, y1 };
    const src = previewDetailUrl(documentId, page, imageVersion, rect, targetWidth);
    if (src === detailSrcRef.current || src === pendingSrcRef.current) return;
    if (detailTimerRef.current) window.clearTimeout(detailTimerRef.current);
    detailTimerRef.current = window.setTimeout(() => {
      if (src === detailSrcRef.current || src === pendingSrcRef.current) return;
      detailTokenRef.current += 1;
      pendingSrcRef.current = src;
      setPendingDetail({ key: detailTokenRef.current, rect, src });
    }, 120);
  }, [loaded, naturalSize, documentId, page, imageVersion, clearDetail]);

  // A rotation changes the underlying page; drop any detail crop immediately.
  const [prevImageVersion, setPrevImageVersion] = useState(imageVersion);
  if (prevImageVersion !== imageVersion) {
    setPrevImageVersion(imageVersion);
    setDetail(null);
    setPendingDetail(null);
  }

  useEffect(() => {
    detailSrcRef.current = null;
    pendingSrcRef.current = null;
  }, [imageVersion]);

  useEffect(() => {
    scheduleDetail();
  }, [scheduleDetail, displayWidth, displayHeight]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || failed) return;
    viewport.addEventListener("scroll", scheduleDetail, { passive: true });
    return () => viewport.removeEventListener("scroll", scheduleDetail);
  }, [scheduleDetail, failed]);

  useEffect(
    () => () => {
      if (detailTimerRef.current) window.clearTimeout(detailTimerRef.current);
    },
    [],
  );

  return (
    <div className="relative flex min-h-[300px] w-full items-center justify-center">
      <div
        aria-busy={rotationBusy}
        className="absolute right-2 top-2 z-10 flex items-center gap-0.5 rounded-lg border border-line bg-surface/95 p-1 shadow-card backdrop-blur-[2px] sm:right-4 sm:top-4"
      >
        <button
          type="button"
          onClick={() => handleRotate("left", (rotation + 270) % 360)}
          disabled={rotationBusy}
          aria-busy={pendingRotation === "left"}
          aria-label="Rotate page left 90 degrees"
          title={
            pendingRotation === "left"
              ? "Rotating page…"
              : ocrPending
                ? "Wait for OCR to finish"
                : "Rotate left 90°"
          }
          className={cn(
            "grid size-8 place-items-center rounded-md text-ink-soft transition-colors hover:bg-paper-deep hover:text-ink disabled:cursor-not-allowed disabled:opacity-40",
            pendingRotation === "left" && "text-accent disabled:opacity-100",
          )}
        >
          {pendingRotation === "left" ? (
            <LoaderCircle className="size-4 animate-spin" />
          ) : (
            <RotateCcw className="size-4" />
          )}
        </button>
        <span className="min-w-7 text-center text-[10px] font-medium tabular-nums text-ink-faint">
          {rotation}°
        </span>
        <button
          type="button"
          onClick={() => handleRotate("right", (rotation + 90) % 360)}
          disabled={rotationBusy}
          aria-busy={pendingRotation === "right"}
          aria-label="Rotate page right 90 degrees"
          title={
            pendingRotation === "right"
              ? "Rotating page…"
              : ocrPending
                ? "Wait for OCR to finish"
                : "Rotate right 90°"
          }
          className={cn(
            "grid size-8 place-items-center rounded-md text-ink-soft transition-colors hover:bg-paper-deep hover:text-ink disabled:cursor-not-allowed disabled:opacity-40",
            pendingRotation === "right" && "text-accent disabled:opacity-100",
          )}
        >
          {pendingRotation === "right" ? (
            <LoaderCircle className="size-4 animate-spin" />
          ) : (
            <RotateCw className="size-4" />
          )}
        </button>
        <button
          type="button"
          onClick={() => handleRotate("reset", 0)}
          disabled={rotationBusy || rotation === 0}
          aria-busy={pendingRotation === "reset"}
          aria-label="Reset page rotation"
          title={
            pendingRotation === "reset"
              ? "Rotating page…"
              : ocrPending
                ? "Wait for OCR to finish"
                : "Reset rotation"
          }
          className={cn(
            "grid size-8 place-items-center rounded-md text-ink-soft transition-colors hover:bg-paper-deep hover:text-ink disabled:cursor-not-allowed disabled:opacity-40",
            pendingRotation === "reset" && "text-accent disabled:opacity-100",
          )}
        >
          {pendingRotation === "reset" ? (
            <LoaderCircle className="size-4 animate-spin" />
          ) : (
            <Undo2 className="size-4" />
          )}
        </button>
        <span className="mx-0.5 h-5 w-px bg-line-soft" aria-hidden="true" />
        <button
          type="button"
          onClick={zoomOut}
          disabled={!fitSize || !canZoomOut}
          aria-label="Zoom out"
          title="Zoom out (scroll down)"
          className="grid size-8 place-items-center rounded-md text-ink-soft transition-colors hover:bg-paper-deep hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ZoomOut className="size-4" />
        </button>
        <button
          type="button"
          onClick={resetZoom}
          disabled={!fitSize || zoom === 1}
          aria-label="Fit page to window"
          title="Fit page to window"
          className="grid h-8 min-w-11 place-items-center rounded-md px-1 text-[10px] font-medium tabular-nums text-ink-soft transition-colors hover:bg-paper-deep hover:text-ink disabled:cursor-default disabled:opacity-60"
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          type="button"
          onClick={zoomIn}
          disabled={!fitSize || !canZoomIn}
          aria-label="Zoom in"
          title="Zoom in (scroll up)"
          className="grid size-8 place-items-center rounded-md text-ink-soft transition-colors hover:bg-paper-deep hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ZoomIn className="size-4" />
        </button>
      </div>

      {pendingRotation && !ocrPending && !ocrError ? (
        <div
          aria-live="polite"
          className="absolute bottom-2 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full border border-[#b7d2df] bg-[#f1f7fa]/95 px-3 py-1.5 text-[10.5px] font-medium text-info shadow-card backdrop-blur-[2px]"
        >
          <LoaderCircle className="size-3.5 animate-spin" />
          Rotating page…
        </div>
      ) : null}
      {ocrPending ? (
        <div className="absolute bottom-2 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full border border-[#b7d2df] bg-[#f1f7fa]/95 px-3 py-1.5 text-[10.5px] font-medium text-info shadow-card backdrop-blur-[2px]">
          <LoaderCircle className="size-3.5 animate-spin" />
          Updating OCR for this page…
        </div>
      ) : null}
      {ocrError && !ocrPending ? (
        <div className="absolute bottom-2 left-1/2 z-10 flex max-w-[min(92%,32rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-lg border border-[#efb8b2] bg-[#fdf4f2]/95 px-3 py-1.5 text-[10.5px] font-medium text-danger shadow-card backdrop-blur-[2px]">
          <FileWarning className="size-3.5 shrink-0" />
          <span>OCR update failed.</span>
          {onRetryOcr ? (
            <button
              type="button"
              onClick={onRetryOcr}
              className="rounded border border-[#e8b6b0] bg-surface px-1.5 py-0.5 text-[10px] font-semibold text-danger transition-colors hover:bg-danger-soft"
            >
              Retry OCR
            </button>
          ) : null}
        </div>
      ) : null}

      {!loaded && !failed ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-ink-faint">
          <LoaderCircle className="size-5 animate-spin" />
          <span className="text-[11px]">Rendering page {page}…</span>
        </div>
      ) : null}
      {failed ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-line bg-surface px-8 py-10 text-ink-soft shadow-card">
          <FileWarning className="size-7 text-ink-faint" />
          <p className="text-[12px] font-medium">The page preview could not be loaded.</p>
          <p className="text-[10.5px] text-ink-faint">The source PDF may be unavailable.</p>
        </div>
      ) : (
        <div
          ref={viewportRef}
          className={cn(
            "relative max-h-[52vh] w-full overflow-auto rounded-[2px] md:max-h-[calc(90vh-13rem)]",
            zoom > 1 && "cursor-grab touch-none select-none",
            panning && "cursor-grabbing",
          )}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endPan}
          onPointerCancel={endPan}
          onLostPointerCapture={stopPan}
        >
          <div
            className={cn("flex min-h-[300px]", zoom > 1 ? "w-max min-w-full" : "w-full")}
            style={{ padding: PREVIEW_PADDING }}
          >
            <div
              className={cn("relative m-auto shrink-0", fitSize ? "visible" : "invisible")}
              style={
                fitSize ? { width: displayWidth, height: displayHeight } : { width: 0, height: 0 }
              }
              onMouseMove={handleMouseMove}
              onMouseLeave={onHoverEnd}
            >
              <img
                ref={imageRef}
                src={previewUrl(documentId, page, imageVersion)}
                alt={`Page ${page} of the scanned document`}
                draggable={false}
                onLoad={(event) => {
                  const target = event.currentTarget;
                  setNaturalSize({ width: target.naturalWidth, height: target.naturalHeight });
                  setLoaded(true);
                }}
                onError={() => setFailed(true)}
                className={cn(
                  "block h-full w-full rounded-[2px] border border-[#cfc7b6] bg-white object-contain shadow-[0_2px_4px_rgb(60_50_30/0.12),0_18px_36px_-18px_rgb(60_50_30/0.45)] transition-opacity duration-200",
                  loaded ? "opacity-100" : "opacity-0",
                )}
              />
              {pendingDetail ? (
                <img
                  key={pendingDetail.key}
                  src={pendingDetail.src}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  onLoad={() => {
                    detailSrcRef.current = pendingDetail.src;
                    pendingSrcRef.current = null;
                    setDetail(pendingDetail);
                    setPendingDetail(null);
                  }}
                  onError={() => {
                    pendingSrcRef.current = null;
                    setPendingDetail(null);
                  }}
                  className="pointer-events-none absolute opacity-0"
                  style={detailCropStyle(pendingDetail.rect)}
                />
              ) : null}
              {detail ? (
                <img
                  src={detail.src}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  className="pointer-events-none absolute"
                  style={detailCropStyle(detail.rect)}
                />
              ) : null}
              {pageText && loaded ? (
                <OcrBoxes pageText={pageText} showBoxes={showBoxes} hoveredLine={hoveredLine} />
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function detailCropStyle(rect: PreviewDetailRect) {
  return {
    left: `${rect.x0 * 100}%`,
    top: `${rect.y0 * 100}%`,
    width: `${(rect.x1 - rect.x0) * 100}%`,
    height: `${(rect.y1 - rect.y0) * 100}%`,
  };
}

function fitPreviewSize(
  natural: { width: number; height: number },
  maxWidth: number,
  maxHeight: number,
) {
  if (natural.width <= 0 || natural.height <= 0 || maxWidth <= 0 || maxHeight <= 0) {
    return null;
  }
  const scale = Math.min(maxWidth / natural.width, maxHeight / natural.height);
  return { width: natural.width * scale, height: natural.height * scale };
}

function stepZoom(current: number, direction: 1 | -1): number {
  if (direction > 0) {
    return ZOOM_LEVELS.find((level) => level > current) ?? current;
  }
  return [...ZOOM_LEVELS].reverse().find((level) => level < current) ?? current;
}

function OcrBoxes({
  pageText,
  showBoxes,
  hoveredLine,
}: {
  pageText: PageText;
  showBoxes: boolean;
  hoveredLine: number | null;
}) {
  const activeLine = hoveredLine != null ? pageText.lines[hoveredLine] : undefined;
  const activeGeometry = useMemo(
    () =>
      activeLine
        ? normalizedBox(activeLine.box, pageText.image_width, pageText.image_height)
        : null,
    [activeLine, pageText.image_width, pageText.image_height],
  );
  const [dimGeometry, setDimGeometry] = useState<BoxGeometry | null>(activeGeometry);
  if (activeGeometry && activeGeometry !== dimGeometry) {
    setDimGeometry(activeGeometry);
  }

  return (
    <div
      className="pointer-events-none absolute inset-0 overflow-hidden rounded-[2px]"
      aria-hidden="true"
    >
      <div
        className={cn(
          "absolute inset-0 transition-opacity duration-150 ease-out",
          activeGeometry ? "opacity-100" : "opacity-0",
        )}
      >
        {dimGeometry ? (
          <>
            <span
              className="absolute inset-x-0 top-0 bg-[#14201b]/45"
              style={{ height: `${dimGeometry.top * 100}%` }}
            />
            <span
              className="absolute inset-x-0 bottom-0 bg-[#14201b]/45"
              style={{ height: `${(1 - dimGeometry.bottom) * 100}%` }}
            />
            <span
              className="absolute left-0 bg-[#14201b]/45"
              style={{
                top: `${dimGeometry.top * 100}%`,
                width: `${dimGeometry.left * 100}%`,
                height: `${(dimGeometry.bottom - dimGeometry.top) * 100}%`,
              }}
            />
            <span
              className="absolute right-0 bg-[#14201b]/45"
              style={{
                top: `${dimGeometry.top * 100}%`,
                width: `${(1 - dimGeometry.right) * 100}%`,
                height: `${(dimGeometry.bottom - dimGeometry.top) * 100}%`,
              }}
            />
          </>
        ) : null}
      </div>
      {pageText.lines.map((line, index) => {
        const geometry = normalizedBox(line.box, pageText.image_width, pageText.image_height);
        if (!geometry) return null;
        const active = hoveredLine === index;
        if (!showBoxes && !active) return null;
        return (
          <span
            key={index}
            style={percentBoxStyle(geometry)}
            className={cn(
              "absolute rounded-[2px] transition-colors duration-100",
              active ? "bg-[#0f766e]/20" : "border border-[#0f766e]/70 bg-[#0f766e]/10",
            )}
          />
        );
      })}
    </div>
  );
}

interface BoxGeometry {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function normalizedBox(box: number[], width: number, height: number): BoxGeometry | null {
  if (box.length !== 4 || width <= 0 || height <= 0) return null;
  const [x0, y0, x1, y1] = box;
  if (![x0, y0, x1, y1].every(Number.isFinite)) return null;
  const left = clamp(Math.min(x0, x1) / width, 0, 1);
  const right = clamp(Math.max(x0, x1) / width, 0, 1);
  const top = clamp(Math.min(y0, y1) / height, 0, 1);
  const bottom = clamp(Math.max(y0, y1) / height, 0, 1);
  if (right <= left || bottom <= top) return null;
  return { left, right, top, bottom };
}

function percentBoxStyle(geometry: BoxGeometry) {
  return {
    left: `${geometry.left * 100}%`,
    top: `${geometry.top * 100}%`,
    width: `${(geometry.right - geometry.left) * 100}%`,
    height: `${(geometry.bottom - geometry.top) * 100}%`,
  };
}

function lineAtPoint(
  pageText: PageText,
  imageRect: DOMRect,
  clientX: number,
  clientY: number,
): number | null {
  if (imageRect.width <= 0 || imageRect.height <= 0) return null;
  const x = (clientX - imageRect.left) / imageRect.width;
  const y = (clientY - imageRect.top) / imageRect.height;
  const toleranceX = 4 / imageRect.width;
  const toleranceY = 4 / imageRect.height;
  let hit: number | null = null;
  let smallestArea = Infinity;

  pageText.lines.forEach((line, index) => {
    const geometry = normalizedBox(line.box, pageText.image_width, pageText.image_height);
    if (!geometry) return;
    if (
      x < geometry.left - toleranceX ||
      x > geometry.right + toleranceX ||
      y < geometry.top - toleranceY ||
      y > geometry.bottom + toleranceY
    ) {
      return;
    }
    const area = (geometry.right - geometry.left) * (geometry.bottom - geometry.top);
    if (area < smallestArea) {
      smallestArea = area;
      hit = index;
    }
  });

  return hit;
}

function OcrTextPanel({
  page,
  pending,
  error,
  data,
  loading,
  queryError,
  hasBoxes,
  showBoxes,
  hoveredLine,
  hoverSource,
  onShowBoxesChange,
  onHoverLine,
  onHoverEnd,
  onRetryQuery,
  onRetryOcr,
}: {
  page: number | null;
  pending: boolean;
  error: string | null;
  data: PageText | null;
  loading: boolean;
  queryError: string | null;
  hasBoxes: boolean;
  showBoxes: boolean;
  hoveredLine: number | null;
  hoverSource: "image" | "text" | null;
  onShowBoxesChange: (show: boolean) => void;
  onHoverLine: (line: number | null) => void;
  onHoverEnd: () => void;
  onRetryQuery: () => void;
  onRetryOcr?: () => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (hoverSource !== "image" || hoveredLine == null) return;
    const container = scrollRef.current;
    const item = container?.querySelector<HTMLElement>(`[data-ocr-line="${hoveredLine}"]`);
    if (!container || !item) return;
    const containerRect = container.getBoundingClientRect();
    const itemRect = item.getBoundingClientRect();
    const margin = 10;
    let delta = 0;
    if (itemRect.top < containerRect.top + margin) {
      delta = itemRect.top - (containerRect.top + margin);
    } else if (itemRect.bottom > containerRect.bottom - margin) {
      delta = itemRect.bottom - (containerRect.bottom - margin);
    }
    if (delta === 0) return;
    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth";
    container.scrollTo({ top: container.scrollTop + delta, behavior });
  }, [hoverSource, hoveredLine]);

  const average =
    data?.average_score != null
      ? Math.max(0, Math.min(100, Math.round(data.average_score * 100)))
      : null;
  const subtitle = pending
    ? "Refreshing this page…"
    : error
      ? "The last OCR refresh failed"
      : queryError
        ? "Text unavailable"
        : data?.skipped
          ? "Kept as-is · existing text"
          : data
            ? `${data.lines.length.toLocaleString()} ${data.lines.length === 1 ? "line" : "lines"}${
                average != null ? ` · ${average}% avg confidence` : ""
              }`
            : "Read-only recognition preview";

  return (
    <aside
      aria-label={page ? `OCR text for page ${page}` : "OCR text preview"}
      aria-busy={pending || loading}
      className="flex max-h-[45vh] min-h-0 flex-col border-t border-line-soft bg-surface md:max-h-[calc(90vh-13rem)] md:border-l md:border-t-0"
    >
      <div className="flex shrink-0 items-start gap-2 border-b border-line-soft px-3.5 py-3">
        <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-md border border-[#b7d2df] bg-[#f1f7fa] text-info">
          <ScanText className="size-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">
              OCR text
            </p>
            <span className="rounded bg-paper-deep px-1 py-0.5 text-[8px] font-semibold uppercase tracking-[0.08em] text-ink-faint">
              Read only
            </span>
          </div>
          <p className="mt-0.5 text-[10.5px] leading-4 text-ink-soft">{subtitle}</p>
        </div>
        <button
          type="button"
          disabled={!hasBoxes}
          aria-pressed={showBoxes}
          onClick={() => onShowBoxesChange(!showBoxes)}
          title={hasBoxes ? "Outline recognized text on the page" : "No text boxes available"}
          className={cn(
            "inline-flex h-7 shrink-0 items-center gap-1 rounded-md border px-2 text-[10px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40",
            showBoxes
              ? "border-[#0f766e] bg-[#0f766e] text-white"
              : "border-line bg-surface text-ink-soft hover:bg-paper-deep",
          )}
        >
          <Boxes className="size-3.5" />
          Boxes
        </button>
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        {pending ? (
          <PanelState
            icon={<LoaderCircle className="size-4 animate-spin" />}
            title="Updating OCR for this page…"
            copy="The text preview will refresh when recognition finishes."
          />
        ) : error ? (
          <PanelState
            icon={<FileWarning className="size-4" />}
            tone="danger"
            title="OCR update failed"
            copy={error}
            action={
              onRetryOcr ? (
                <Button variant="secondary" size="sm" onClick={onRetryOcr}>
                  Retry OCR
                </Button>
              ) : null
            }
          />
        ) : loading ? (
          <PanelState
            icon={<LoaderCircle className="size-4 animate-spin" />}
            title="Loading OCR text…"
            copy="Reading the recognized lines for this page."
          />
        ) : queryError ? (
          <PanelState
            icon={<FileWarning className="size-4" />}
            tone="danger"
            title="OCR text is unavailable"
            copy={queryError}
            action={
              <Button variant="secondary" size="sm" onClick={onRetryQuery}>
                Try again
              </Button>
            }
          />
        ) : !data ? (
          <PanelState
            icon={<ScanText className="size-4" />}
            title="No OCR text loaded"
            copy="Open another page or try again."
          />
        ) : data.skipped ? (
          <PanelState
            icon={<ScanText className="size-4" />}
            title="Text kept as-is"
            copy="This page already has a visible text layer, so it was not re-OCR'd. Rotation still works normally."
          />
        ) : data.lines.length === 0 ? (
          <PanelState
            icon={<ScanText className="size-4" />}
            title="No text recognized"
            copy="OCR did not find any text on this page. Check the scan or rotate it."
          />
        ) : (
          <ol className="space-y-0.5" onMouseLeave={onHoverEnd}>
            {data.lines.map((line, index) => {
              const confidence = Math.max(0, Math.min(100, Math.round(line.score * 100)));
              return (
                <li
                  key={`${index}-${line.text.slice(0, 16)}`}
                  data-ocr-line={index}
                  onMouseEnter={() => onHoverLine(index)}
                  className={cn(
                    "flex items-start gap-2 rounded px-2 py-1.5 transition-colors",
                    hoveredLine === index ? "bg-accent-soft/80" : "hover:bg-paper-deep/60",
                  )}
                >
                  <span className="min-w-0 flex-1 whitespace-pre-wrap break-words text-[11.5px] leading-[1.55] text-ink">
                    {line.text}
                  </span>
                  <span
                    title={`Confidence ${confidence}%`}
                    className={cn(
                      "mt-0.5 shrink-0 text-[9px] font-medium tabular-nums",
                      confidence < 80 ? "text-warn" : "text-ink-faint",
                    )}
                  >
                    {confidence}%
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </aside>
  );
}

function PanelState({
  icon,
  title,
  copy,
  tone,
  action,
}: {
  icon: ReactNode;
  title: string;
  copy: string;
  tone?: "danger";
  action?: ReactNode;
}) {
  return (
    <div className="flex h-full flex-col items-center justify-center px-5 py-10 text-center">
      <span
        className={cn(
          "grid size-9 place-items-center rounded-full border",
          tone === "danger"
            ? "border-[#efb8b2] bg-[#fdf4f2] text-danger"
            : "border-line bg-paper-deep text-ink-faint",
        )}
      >
        {icon}
      </span>
      <p className="mt-3 text-[12px] font-semibold text-ink">{title}</p>
      <p className="mt-1 max-w-[30ch] break-words text-[10.5px] leading-4 text-ink-soft">{copy}</p>
      {action ? <div className="mt-3">{action}</div> : null}
    </div>
  );
}
