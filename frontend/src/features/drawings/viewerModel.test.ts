import { describe, expect, it } from 'vitest';
import {
  drawingPoint,
  fitScale,
  isDrag,
  MAX_ZOOM,
  MIN_ZOOM,
  PIN_STATUSES,
  zoomIn,
  zoomOut,
} from './viewerModel';
import { validateDrawing } from './prepareDrawing';

describe('Drawing coordinate transforms', () => {
  it.each([
    { left: 100, top: 60, width: 1000, height: 700 },
    { left: -320, top: 140, width: 2000, height: 1400 },
    { left: 24, top: -20, width: 300, height: 210 },
  ])('preserves normalized coordinates through zoom, pan and resizing: %o', (rect) => {
    const point = drawingPoint(
      { x: rect.left + rect.width * 0.42, y: rect.top + rect.height * 0.68 },
      rect,
    )!;
    expect(point.x).toBeCloseTo(0.42, 12);
    expect(point.y).toBeCloseTo(0.68, 12);
  });
  it('ignores toolbar, margins and invalid/zero-sized surfaces', () => {
    const rect = { left: 100, top: 100, width: 600, height: 400 };
    expect(drawingPoint({ x: 50, y: 150 }, rect)).toBeNull();
    expect(drawingPoint({ x: 150, y: 80 }, rect)).toBeNull();
    expect(drawingPoint({ x: 150, y: 150 }, { ...rect, width: 0 })).toBeNull();
    expect(drawingPoint({ x: NaN, y: 150 }, rect)).toBeNull();
    expect(drawingPoint({ x: 700, y: 500 }, rect)).toEqual({ x: 1, y: 1 });
  });
  it('distinguishes dragging from clicking and fits both orientations', () => {
    expect(isDrag({ x: 0, y: 0 }, { x: 3, y: 2 })).toBe(false);
    expect(isDrag({ x: 0, y: 0 }, { x: 6, y: 0 })).toBe(true);
    expect(
      fitScale({ width: 800, height: 600 }, { width: 1000, height: 700 }) * 1000,
    ).toBeLessThanOrEqual(800);
    expect(
      fitScale({ width: 320, height: 600 }, { width: 700, height: 1000 }) * 1000,
    ).toBeLessThanOrEqual(600);
  });
  it('zooms out to 25% and in to 800%, and stops at both limits (SRS 4.4.4)', () => {
    expect(MIN_ZOOM).toBe(0.25);
    let zoom = 1;
    for (let step = 0; step < 20; step += 1) zoom = zoomOut(zoom);
    expect(zoom).toBe(0.25);
    expect(zoomOut(MIN_ZOOM)).toBe(MIN_ZOOM);
    expect(zoomOut(0.4096)).toBeCloseTo(0.32768, 10);
    for (let step = 0; step < 40; step += 1) zoom = zoomIn(zoom);
    expect(zoom).toBe(MAX_ZOOM);
    expect(zoomIn(MAX_ZOOM)).toBe(MAX_ZOOM);
  });
  it('derives requested status colors and includes text/icons beyond color', () => {
    expect(PIN_STATUSES.in_progress.color).toBe('#EAB308');
    expect(PIN_STATUSES.ready_for_review.color).toBe('#2563EB');
    for (const appearance of Object.values(PIN_STATUSES)) {
      expect(appearance.symbol).not.toBe('');
      expect(appearance.label).not.toBe('');
    }
  });
});

describe('Drawing file validation', () => {
  it.each([
    ['plan.pdf', 'application/pdf'],
    ['plan.png', 'image/png'],
    ['plan.JPG', 'image/jpeg'],
  ])('accepts %s', (name, type) => {
    expect(validateDrawing(new File(['content'], name, { type }))).toBeNull();
  });
  it('rejects empty files, mismatched extensions and oversize files', () => {
    expect(validateDrawing(new File([], 'empty.pdf', { type: 'application/pdf' }))).toMatch(
      /empty/,
    );
    expect(validateDrawing(new File(['content'], 'script.svg', { type: 'image/png' }))).toMatch(
      /Choose/,
    );
    const file = new File(['content'], 'large.pdf', { type: 'application/pdf' });
    Object.defineProperty(file, 'size', { value: 100 * 1024 * 1024 + 1 });
    expect(validateDrawing(file)).toMatch(/100 MB/);
  });
});
