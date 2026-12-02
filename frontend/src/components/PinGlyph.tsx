import type { ItemStatus } from '../lib/types';
import { STATUS_LABEL } from '../lib/types';

// Pin geometry lives in a 40 x 48 box. The tip (20, 46) is the exact location on the drawing.
export const PIN_W = 40;
export const PIN_H = 48;
export const PIN_TIP = { x: 20, y: 46 } as const;

// Hex values, not var(): SVG presentation attributes do not reliably accept CSS variables.
// Keep in sync with --color-open, --color-progress, --color-review, --color-closed.
const FILL: Record<ItemStatus, string> = {
  open: '#D62828',
  in_progress: '#F76707',
  ready_for_review: '#2563EB',
  closed: '#6B7280',
};
const GOLD = '#FDB515';
const SVG_FONT = '"Archivo Variable", Archivo, Arial, sans-serif';
// In progress uses a black number because white on orange fails contrast.
const NUMBER: Record<ItemStatus, string> = {
  open: '#ffffff',
  in_progress: '#000000',
  ready_for_review: '#ffffff',
  closed: '#ffffff',
};

function StatusBadgeIcon({ status }: { status: ItemStatus }) {
  if (status === 'open') {
    return <circle cx="34" cy="7" r="3.2" fill="none" stroke="#000" strokeWidth="1.6" />;
  }
  if (status === 'in_progress') {
    return (
      <>
        <circle cx="34" cy="7" r="3.4" fill="none" stroke="#000" strokeWidth="1.4" />
        <path d="M34 3.6 A3.4 3.4 0 0 0 34 10.4 Z" fill="#000" />
      </>
    );
  }
  if (status === 'ready_for_review') {
    return <path d="M34 3.4 L37.6 7 L34 10.6 L30.4 7 Z" fill="none" stroke="#000" strokeWidth="1.5" />;
  }
  return (
    <polyline points="31,7.2 33.2,9.3 37,5" fill="none" stroke="#000" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" />
  );
}

/** Raw pin shapes as an SVG <g>, for use INSIDE another <svg> (floor plan, drawing viewer). */
export function PinShape({ number, status, overdue = false }: { number: number; status: ItemStatus; overdue?: boolean }) {
  const fontSize = number < 100 ? 14 : 11.5;
  return (
    <g>
      <path
        d="M20 46 C17 41 5 31 5 19 A15 15 0 1 1 35 19 C35 31 23 41 20 46 Z"
        fill={FILL[status]} stroke="#000" strokeWidth="1.5" strokeLinejoin="round"
      />
      <text
        x="20" y="19.5" textAnchor="middle" dominantBaseline="central"
        fontSize={fontSize} fontWeight={700} fill={NUMBER[status]}
        style={{ fontFamily: SVG_FONT, fontStretch: '87.5%' }}
      >
        {number}
      </text>
      <circle cx="34" cy="7" r="7" fill="#fff" stroke="#000" strokeWidth="1.25" />
      <StatusBadgeIcon status={status} />
      {overdue && (
        <>
          <circle cx="6" cy="7" r="7" fill="#000" />
          <circle cx="6" cy="7" r="3.6" fill="none" stroke={GOLD} strokeWidth="1.5" />
          <polyline points="6,5 6,7.3 7.6,8.4" fill="none" stroke={GOLD} strokeWidth="1.3" strokeLinecap="round" />
        </>
      )}
    </g>
  );
}

/** Standalone pin, e.g. in a legend. Size is the rendered width in px. */
export function PinGlyph({ number, status, overdue = false, size = 40 }: {
  number: number; status: ItemStatus; overdue?: boolean; size?: number;
}) {
  return (
    <svg viewBox={`0 0 ${PIN_W} ${PIN_H}`} width={size} height={(size * PIN_H) / PIN_W}
      overflow="visible" role="img"
      aria-label={`Item ${number}, ${STATUS_LABEL[status]}${overdue ? ', overdue' : ''}`}>
      <PinShape number={number} status={status} overdue={overdue} />
    </svg>
  );
}

/** Round pin head used as an item's identity in lists. Decorative: the row text carries number and status. */
export function PinHead({ number, status, size = 36 }: { number: number; status: ItemStatus; size?: number }) {
  return (
    <svg viewBox="0 0 40 40" width={size} height={size} aria-hidden="true" className="shrink-0">
      <circle cx="20" cy="20" r="15" fill={FILL[status]} stroke="#000" strokeWidth="1.5" />
      <text x="20" y="20.5" textAnchor="middle" dominantBaseline="central"
        fontSize={number < 100 ? 14 : 11.5} fontWeight={700} fill={NUMBER[status]}
        style={{ fontFamily: SVG_FONT, fontStretch: '87.5%' }}>
        {number}
      </text>
    </svg>
  );
}
