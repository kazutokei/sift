import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Loader2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfPreviewProps {
  assetUrl: string;
  fileName: string;
  filePath: string;
  compact?: boolean;
  onOpenFile: (path: string) => void;
  onError?: (message: string) => void;
}

export function PdfPreview({
  assetUrl,
  fileName,
  filePath,
  compact = false,
  onOpenFile,
  onError,
}: PdfPreviewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const docRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);

  const [numPages, setNumPages] = useState(0);
  const [pageNum, setPageNum] = useState(1);
  const [zoomed, setZoomed] = useState(false);
  const [containerWidth, setContainerWidth] = useState(640);
  const [loading, setLoading] = useState(true);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const ro = new ResizeObserver((entries) => {
      const nextWidth = Math.max(Math.floor(entries[0]?.contentRect.width ?? 640) - 32, 240);
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        setContainerWidth((prev) => (Math.abs(prev - nextWidth) >= 16 ? nextWidth : prev));
      }, 120);
    });
    ro.observe(el);
    return () => {
      if (timer !== null) clearTimeout(timer);
      ro.disconnect();
    };
  }, []);

  // Load PDF document bytes via fetch so Windows never holds a file handle lock.
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;

    setLoading(true);
    setError(null);
    setNumPages(0);
    setPageNum(1);
    setZoomed(false);

    (async () => {
      try {
        const res = await fetch(assetUrl, { signal: controller.signal });
        if (!res.ok) {
          throw new Error(`Could not read PDF (HTTP ${res.status})`);
        }
        const data = await res.arrayBuffer();
        if (cancelled) return;

        loadingTask = pdfjsLib.getDocument({ data });
        const pdf = await loadingTask.promise;
        if (cancelled) {
          void loadingTask.destroy();
          return;
        }
        docRef.current = pdf;
        setNumPages(pdf.numPages);
        setLoading(false);
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : 'Could not render PDF';
        setError(msg);
        setLoading(false);
        onError?.(msg);
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
      docRef.current = null;
      if (loadingTask) {
        void loadingTask.destroy();
      }
    };
  }, [assetUrl]);

  // Render active page onto canvas.
  useEffect(() => {
    const pdf = docRef.current;
    const canvas = canvasRef.current;
    if (!pdf || !canvas || numPages === 0) return;

    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;
    let activePage: pdfjsLib.PDFPageProxy | null = null;
    setError(null);
    setRendering(true);

    (async () => {
      try {
        const page = await pdf.getPage(pageNum);
        activePage = page;
        if (cancelled) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const widthBasis = containerRef.current
          ? Math.max(containerRef.current.clientWidth - 32, 240)
          : containerWidth;
        const fitScale = Math.min(widthBasis / baseViewport.width, compact ? 1.25 : 1.8);
        const displayScale = zoomed ? fitScale * 1.6 : fitScale;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        const viewport = page.getViewport({ scale: displayScale * dpr });
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = `${Math.floor(viewport.width / dpr)}px`;
        canvas.style.height = `${Math.floor(viewport.height / dpr)}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        renderTask = page.render({ canvasContext: ctx, canvas, viewport });
        await renderTask.promise;
      } catch (err) {
        if (cancelled) return;
        const name = err instanceof Error ? err.name : '';
        if (name !== 'RenderingCancelledException') {
          setError(err instanceof Error ? err.message : 'Failed to render PDF page');
        }
      } finally {
        if (activePage) {
          try {
            activePage.cleanup();
          } catch {
            // Ignore cleanup errors.
          }
        }
        if (!cancelled) setRendering(false);
      }
    })();

    return () => {
      cancelled = true;
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {
          // Ignore cancellation errors.
        }
      }
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [numPages, pageNum, zoomed, compact, containerWidth]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.08] bg-[#141415] px-3 py-2 text-xs">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-[#a1a1a6]">PDF · {fileName}</span>
          {numPages > 0 && (
            <div className="flex shrink-0 items-center gap-1 rounded-md border border-white/[0.08] bg-[#19191b] px-1.5 py-0.5">
              <button
                type="button"
                aria-label="Previous page"
                disabled={pageNum <= 1}
                onClick={() => setPageNum((p) => Math.max(1, p - 1))}
                className="rounded p-0.5 text-[#a1a1a6] hover:bg-[#232325] hover:text-[#ededed] disabled:opacity-30"
              >
                <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.5} />
              </button>
              <span className="font-mono-num px-1 text-[11px] text-[#ededed]">
                {pageNum} / {numPages}
              </span>
              <button
                type="button"
                aria-label="Next page"
                disabled={pageNum >= numPages}
                onClick={() => setPageNum((p) => Math.min(numPages, p + 1))}
                className="rounded p-0.5 text-[#a1a1a6] hover:bg-[#232325] hover:text-[#ededed] disabled:opacity-30"
              >
                <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.5} />
              </button>
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {numPages > 0 && (
            <button
              type="button"
              aria-label={zoomed ? 'Fit PDF' : 'Zoom PDF'}
              aria-pressed={zoomed}
              onClick={() => setZoomed((z) => !z)}
              className="flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#19191b] px-2 py-1 text-xs font-medium text-[#ededed] hover:bg-[#232325]"
            >
              {zoomed ? (
                <ZoomOut className="h-3.5 w-3.5 text-[#a1a1a6]" strokeWidth={1.5} />
              ) : (
                <ZoomIn className="h-3.5 w-3.5 text-[#a1a1a6]" strokeWidth={1.5} />
              )}
              <span>{zoomed ? 'Fit' : 'Zoom'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenFile(filePath)}
            className="flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-[#19191b] px-2.5 py-1 text-xs font-medium text-[#ededed] hover:bg-[#232325]"
          >
            <ExternalLink className="h-3.5 w-3.5 text-[#a1a1a6]" strokeWidth={1.5} />
            Open in default app
          </button>
        </div>
      </div>

      <div
        ref={containerRef}
        className="relative flex min-h-0 flex-1 overflow-auto bg-[#0f0f10] p-4"
      >
        {loading ? (
          <div className="m-auto flex items-center justify-center gap-2 text-xs text-[#94949b]">
            <Loader2 className="h-4 w-4 animate-spin text-[#a1a1a6]" />
            <span>Rendering PDF</span>
          </div>
        ) : error ? (
          <div className="m-auto flex flex-col items-center justify-center gap-2 text-center text-xs text-[#94949b]">
            <p className="max-w-sm text-[#a1a1a6]">
              Could not render inline preview ({error}).
            </p>
            <button
              type="button"
              onClick={() => onOpenFile(filePath)}
              className="btn-primary mt-1 flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium"
            >
              <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} />
              Open in default app
            </button>
          </div>
        ) : (
          <div className="relative m-auto">
            <canvas
              ref={canvasRef}
              aria-label={`PDF page ${pageNum} of ${fileName}`}
              className="rounded-md shadow-xl shadow-black/50"
            />
            {rendering && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-md bg-black/20">
                <Loader2 className="h-5 w-5 animate-spin text-[#e5a93c]" />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
