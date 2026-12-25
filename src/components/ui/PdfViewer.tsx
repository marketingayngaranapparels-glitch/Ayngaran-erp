import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, FileText, Loader2 } from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  isPdfDataUrl,
  loadPdfTask,
  renderPdfFirstPageToDataUrl,
  renderPdfPageToCanvas,
} from '../../lib/pdf-renderer.ts';
import { fetchAttachmentAsBlob } from '../../lib/costing-uploads.ts';

export function PdfThumbnail({
  dataUrl,
  alt,
  className,
  fallbackClassName,
  label = 'PDF',
  maxWidth = 360,
}: {
  dataUrl: string;
  alt: string;
  className: string;
  fallbackClassName: string;
  label?: string;
  maxWidth?: number;
}) {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setThumbUrl(null);
    if (!isPdfDataUrl(dataUrl)) return;
    void renderPdfFirstPageToDataUrl(dataUrl, maxWidth).then((res) => {
      if (active && res) setThumbUrl(res.dataUrl);
    });
    return () => {
      active = false;
    };
  }, [dataUrl, maxWidth]);

  if (!isPdfDataUrl(dataUrl)) {
    return <img src={dataUrl} alt={alt} className={className} />;
  }

  if (thumbUrl) {
    return <img src={thumbUrl} alt={alt} className={className} />;
  }

  return (
    <div className={fallbackClassName}>
      <FileText className="w-4 h-4" />
      <span className="text-[8px] font-bold leading-none mt-0.5 tracking-wide">{label}</span>
    </div>
  );
}

export function PdfCanvasViewer({
  dataUrl,
  attachmentId,
  zoom = 100,
  fileName,
}: {
  dataUrl?: string;
  attachmentId?: number;
  zoom?: number;
  fileName?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [pageNum, setPageNum] = useState(1);
  const [numPages, setNumPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    let activeTask: ReturnType<typeof loadPdfTask> | null = null;
    setLoading(true);
    setError('');
    setPageNum(1);
    setNumPages(0);
    setPdf(null);

    async function boot() {
      try {
        let source: string | Uint8Array;
        if (attachmentId && attachmentId > 0) {
          const blob = await fetchAttachmentAsBlob(attachmentId);
          if (cancelled) return;
          source = new Uint8Array(await blob.arrayBuffer());
        } else if (dataUrl) {
          source = dataUrl;
        } else {
          setError('No PDF file source available.');
          setLoading(false);
          return;
        }
        if (cancelled) return;

        activeTask = loadPdfTask(source);
        const doc = await activeTask.promise;
        if (cancelled) {
          void activeTask.destroy().catch(() => undefined);
          return;
        }
        setPdf(doc);
        setNumPages(doc.numPages);
        setLoading(false);
      } catch {
        if (!cancelled) {
          setError('Could not render this PDF directly. Please use the Download button above to open it.');
          setLoading(false);
        }
      }
    }

    void boot();

    return () => {
      cancelled = true;
      if (activeTask) {
        void activeTask.destroy().catch(() => undefined);
      }
    };
  }, [dataUrl, attachmentId]);

  useEffect(() => {
    if (!pdf || !canvasRef.current) return;
    let cancelled = false;
    setRendering(true);
    const scale = Math.max(0.5, (zoom / 100) * 1.25);

    void renderPdfPageToCanvas(pdf, pageNum, canvasRef.current, scale)
      .then(() => {
        if (!cancelled) setRendering(false);
      })
      .catch(() => {
        if (!cancelled) {
          setError('Failed to draw PDF page.');
          setRendering(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [pdf, pageNum, zoom]);

  if (loading) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-2 text-slate-500 text-xs p-6">
        <Loader2 className="w-6 h-6 animate-spin text-[#0F766E]" />
        <span>Loading PDF{fileName ? ` (${fileName})` : ''}…</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-2 text-slate-600 text-xs p-6 text-center">
        <FileText className="w-8 h-8 text-slate-300" />
        <p>{error}</p>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {numPages > 1 && (
        <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center justify-center gap-3 text-xs text-slate-700 shrink-0">
          <button
            type="button"
            disabled={pageNum <= 1}
            onClick={() => setPageNum((p) => Math.max(1, p - 1))}
            className="p-1 rounded border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
            aria-label="Previous page"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono text-[11px]">
            Page <strong>{pageNum}</strong> of <strong>{numPages}</strong>
          </span>
          <button
            type="button"
            disabled={pageNum >= numPages}
            onClick={() => setPageNum((p) => Math.min(numPages, p + 1))}
            className="p-1 rounded border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
            aria-label="Next page"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      <div className="flex-1 overflow-auto p-4 bg-slate-200/70 flex items-start justify-center relative">
        {rendering && (
          <div className="absolute top-3 right-3 px-2 py-1 rounded bg-white/90 border border-slate-200 text-[10px] text-slate-600 flex items-center gap-1 shadow-sm">
            <Loader2 className="w-3 h-3 animate-spin" /> Rendering…
          </div>
        )}
        <canvas
          ref={canvasRef}
          className="bg-white shadow-md rounded border border-slate-300 max-w-none"
        />
      </div>
    </div>
  );
}
