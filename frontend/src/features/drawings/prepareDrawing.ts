import { MAX_DRAWING_BYTES } from './api';

export function validateDrawing(file: File): string | null {
  const extension = file.name.split('.').pop()?.toLowerCase();
  const valid =
    (file.type === 'application/pdf' && extension === 'pdf') ||
    (file.type === 'image/png' && extension === 'png') ||
    (file.type === 'image/jpeg' && (extension === 'jpg' || extension === 'jpeg'));
  if (!valid) return 'Choose a PDF, PNG, or JPG drawing.';
  if (file.size > MAX_DRAWING_BYTES) return 'File is larger than 100 MB.';
  if (!file.size) return 'This file is empty.';
  return null;
}

export async function prepareDrawing(file: File) {
  const error = validateDrawing(file);
  if (error) throw new Error(error);
  if (file.type === 'application/pdf') return file;
  // Existing storage accepts PDF only. Embed the original image, without raster
  // downsampling, in a PDF rather than pretending the server accepts image uploads.
  const { PDFDocument } = await import('pdf-lib');
  const document = await PDFDocument.create();
  const bytes =
    typeof file.arrayBuffer === 'function'
      ? await file.arrayBuffer()
      : await new Promise<ArrayBuffer>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as ArrayBuffer);
          reader.onerror = () => reject(new Error('Image could not be read.'));
          reader.readAsArrayBuffer(file);
        });
  const image =
    file.type === 'image/png' ? await document.embedPng(bytes) : await document.embedJpg(bytes);
  const factor = Math.min(1, 3200 / Math.max(image.width, image.height));
  const size = { width: image.width * factor, height: image.height * factor };
  const page = document.addPage([size.width, size.height]);
  page.drawImage(image, { x: 0, y: 0, ...size });
  const pdf = await document.save();
  if (pdf.byteLength > MAX_DRAWING_BYTES)
    throw new Error('The converted PDF exceeds 100 MB. Choose a smaller image.');
  return new File([pdf as Uint8Array<ArrayBuffer>], file.name.replace(/\.(png|jpe?g)$/i, '.pdf'), {
    type: 'application/pdf',
  });
}
