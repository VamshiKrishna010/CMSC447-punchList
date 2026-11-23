import type { Drawing } from '../lib/types';

export type StoredDrawing = { id: string; drawing: Drawing; bytes: Uint8Array };
let database: Promise<IDBDatabase> | undefined;
function open() {
  if (typeof indexedDB === 'undefined') return undefined;
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('punchlist-drawing-demo', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('drawings', { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return database;
}
export async function restoreDemoDrawings(): Promise<StoredDrawing[]> {
  const db = await open();
  if (!db) return [];
  return new Promise((resolve, reject) => {
    const request = db.transaction('drawings').objectStore('drawings').getAll();
    request.onsuccess = () => resolve(request.result as StoredDrawing[]);
    request.onerror = () => reject(request.error);
  });
}
export async function storeDemoDrawing(value: StoredDrawing) {
  const db = await open();
  if (!db) return; // Node tests use the isolated in-memory mock state.
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction('drawings', 'readwrite');
    transaction.objectStore('drawings').put(value);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

// Minimal real PDF for demo drawing files, rendered by the same viewer as uploads.
export async function demoDrawingPdf(name: string) {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  for (let number = 1; number <= 2; number++) {
    const page = document.addPage([1000, 700]);
    page.drawText(`${name} - Page ${number}`, { x: 50, y: 650, size: 20, font });
    page.drawText('Demonstration plan - not a construction document', {
      x: 50,
      y: 625,
      size: 12,
      font,
    });
    for (let row = 0; row < 2; row++)
      for (let column = 0; column < 4; column++) {
        const x = 60 + column * 220,
          y = 80 + row * 240;
        page.drawRectangle({
          x,
          y,
          width: 220,
          height: 240,
          borderWidth: 2,
          borderColor: rgb(0.3, 0.3, 0.3),
        });
        page.drawText(`Room ${number}${row}${column}`, { x: x + 65, y: y + 110, size: 14, font });
      }
  }
  return document.save();
}
