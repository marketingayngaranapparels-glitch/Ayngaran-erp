import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

if (typeof window !== 'undefined' && pdfjsLib.GlobalWorkerOptions.workerSrc !== workerUrl) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
}

const firstPageCache = new Map<string, string>();

export function isPdfDataUrl(url?: string): boolean {
  return Boolean(url && url.startsWith('data:application/pdf'));
}

export function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('Invalid PDF data URL');
  }
  const binary = atob(dataUrl.slice(commaIdx + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function getCacheKey(dataUrl: string, maxWidth: number): string {
  return `${maxWidth}:${dataUrl.length}:${dataUrl.slice(0, 48)}:${dataUrl.slice(-32)}`;
}

export function loadPdfTask(source: string | Uint8Array): pdfjsLib.PDFDocumentLoadingTask {
  if (typeof source !== 'string') {
    return pdfjsLib.getDocument({ data: source });
  }
  if (source.startsWith('data:')) {
    const data = dataUrlToUint8Array(source);
    return pdfjsLib.getDocument({ data });
  }
  return pdfjsLib.getDocument({ url: source });
}

export async function renderPdfPageToCanvas(
  pdf: pdfjsLib.PDFDocumentProxy,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  scale = 1.4,
): Promise<{ width: number; height: number }> {
  const page = await pdf.getPage(pageNumber);
  const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
  const viewport = page.getViewport({ scale });
  const renderViewport = page.getViewport({ scale: scale * dpr });

  canvas.width = Math.max(1, Math.floor(renderViewport.width));
  canvas.height = Math.max(1, Math.floor(renderViewport.height));
  canvas.style.width = `${Math.floor(viewport.width)}px`;
  canvas.style.height = `${Math.floor(viewport.height)}px`;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({
    canvas,
    canvasContext: ctx,
    viewport: renderViewport,
  }).promise;

  return { width: viewport.width, height: viewport.height };
}

export async function renderPdfFirstPageToDataUrl(
  dataUrl: string,
  maxWidth = 900,
): Promise<{ dataUrl: string; width: number; height: number } | null> {
  if (!isPdfDataUrl(dataUrl) || typeof document === 'undefined') return null;

  const key = getCacheKey(dataUrl, maxWidth);
  const cached = firstPageCache.get(key);
  if (cached) {
    const [dims, encoded] = cached.split('|', 2);
    const [w, h] = dims.split('x').map(Number);
    return { dataUrl: cached.slice(dims.length + 1) || encoded, width: w || 1, height: h || 1 };
  }

  let task: pdfjsLib.PDFDocumentLoadingTask | null = null;
  try {
    task = loadPdfTask(dataUrl);
    const pdf = await task.promise;
    const page = await pdf.getPage(1);
    const baseViewport = page.getViewport({ scale: 1 });
    const targetScale = Math.min(2.5, Math.max(0.5, maxWidth / Math.max(baseViewport.width, 1)));
    const viewport = page.getViewport({ scale: targetScale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({
      canvas,
      canvasContext: ctx,
      viewport,
    }).promise;

    const pngUrl = canvas.toDataURL('image/png');
    firstPageCache.set(key, `${canvas.width}x${canvas.height}|${pngUrl}`);
    return { dataUrl: pngUrl, width: canvas.width, height: canvas.height };
  } catch {
    return null;
  } finally {
    if (task) {
      await task.destroy().catch(() => undefined);
    }
  }
}
