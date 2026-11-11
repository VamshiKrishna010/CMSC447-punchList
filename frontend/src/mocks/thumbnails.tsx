import { renderToStaticMarkup } from 'react-dom/server';
import { FloorPlan } from '../features/auth/FloorPlan';

/** Mock-only: turns the sample plan into an <img>-ready data URL so tiles look like real drawing thumbnails. */
export function planThumbnail(viewBox: string): string {
  const svg = renderToStaticMarkup(<FloorPlan viewBox={viewBox} fit="slice" decorative />);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
