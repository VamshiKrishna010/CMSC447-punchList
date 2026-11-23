import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { Size } from './viewerModel';

export function DrawingSurface({
  url,
  page,
  scale,
  onSize,
  onPages,
  onReady,
  onError,
}: {
  url: string;
  page: number;
  scale: number;
  onSize: (size: Size) => void;
  onPages: (count: number) => void;
  onReady: (ready: boolean) => void;
  onError: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null);
  useEffect(() => {
    let active = true;
    let task: ReturnType<(typeof import('pdfjs-dist'))['getDocument']> | undefined;
    onReady(false);
    void import('pdfjs-dist')
      .then((pdfjs) => {
        if (!active) return;
        pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
        task = pdfjs.getDocument({ url });
        return task.promise.then((pdf) => {
          if (active) {
            onPages(pdf.numPages);
            setDocument(pdf);
          }
        });
      })
      .catch(() => {
        if (active) onError();
      });
    return () => {
      active = false;
      void task?.destroy();
    };
  }, [url, onPages, onReady, onError]);
  useEffect(() => {
    if (!document || !canvas.current) return;
    let active = true;
    let task: import('pdfjs-dist').RenderTask | undefined;
    onReady(false);
    void document
      .getPage(page)
      .then((pdfPage) => {
        if (!active || !canvas.current) return;
        const original = pdfPage.getViewport({ scale: 1 });
        onSize({ width: original.width, height: original.height });
        const resolution = Math.min(
          Math.max(1, scale * (window.devicePixelRatio || 1)),
          8,
          Math.sqrt(16_000_000 / (original.width * original.height)),
        );
        const viewport = pdfPage.getViewport({ scale: resolution });
        canvas.current.width = Math.ceil(viewport.width);
        canvas.current.height = Math.ceil(viewport.height);
        task = pdfPage.render({ canvas: canvas.current, viewport });
        return task.promise.then(() => {
          if (active) onReady(true);
        });
      })
      .catch(() => {
        if (active) onError();
      });
    return () => {
      active = false;
      task?.cancel();
    };
  }, [document, page, scale, onSize, onReady, onError]);
  return <canvas ref={canvas} className="drawing-pdf" aria-label={`Drawing page ${page}`} />;
}
