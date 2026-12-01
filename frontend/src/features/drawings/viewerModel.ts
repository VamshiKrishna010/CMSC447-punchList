import { z } from 'zod';

export const pinSchema = z.object({
  id: z.string(),
  drawing_id: z.string(),
  page_number: z.number().int().positive(),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  punch_item_id: z.string().nullable(),
  item_number: z.number().int().nullable(),
  status: z.enum(['open', 'in_progress', 'completed', 'ready_for_review', 'closed']).nullable(),
  is_overdue: z.boolean(),
});
export type DrawingPin = z.infer<typeof pinSchema>;
export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
export const PIN_STATUSES = {
  open: { label: 'Open', color: '#DC2626', symbol: '○', text: '#FFFFFF' },
  in_progress: { label: 'In Progress', color: '#EAB308', symbol: '◐', text: '#000000' },
  ready_for_review: { label: 'Ready for Review', color: '#2563EB', symbol: '◇', text: '#FFFFFF' },
  closed: { label: 'Closed', color: '#16A34A', symbol: '✓', text: '#000000' },
  completed: { label: 'Completed', color: '#16A34A', symbol: '✓', text: '#000000' },
} as const;
export type PinStatus = keyof typeof PIN_STATUSES;

// Zoom is relative to Fit to Screen (1 = 100%). The viewer zooms out to 25% (SRS 4.4.4).
export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 8;
const ZOOM_STEP = 1.25;
export function zoomIn(zoom: number) {
  return Math.min(MAX_ZOOM, zoom * ZOOM_STEP);
}
export function zoomOut(zoom: number) {
  return Math.max(MIN_ZOOM, zoom / ZOOM_STEP);
}

export function fitScale(view: Size, content: Size) {
  return Math.max(
    0.001,
    Math.min(
      Math.max(1, view.width - 48) / content.width,
      Math.max(1, view.height - 48) / content.height,
    ),
  );
}
export function drawingPoint(
  client: Point,
  rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
): Point | null {
  if (rect.width <= 0 || rect.height <= 0) return null;
  const x = (client.x - rect.left) / rect.width;
  const y = (client.y - rect.top) / rect.height;
  return Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x <= 1 && y >= 0 && y <= 1
    ? { x, y }
    : null;
}
export function isDrag(start: Point, end: Point) {
  return Math.hypot(start.x - end.x, start.y - end.y) > 5;
}
