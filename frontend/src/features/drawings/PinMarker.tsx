import { PIN_STATUSES } from './viewerModel';
import type { PinStatus } from './viewerModel';

export function PinMarker({
  x,
  y,
  scale,
  status,
  number,
  title,
  selected,
  onSelect,
}: {
  x: number;
  y: number;
  scale: number;
  status: PinStatus;
  number: number;
  title: string;
  selected?: boolean;
  onSelect: () => void;
}) {
  const appearance = PIN_STATUSES[status];
  return (
    <button
      type="button"
      className={`drawing-pin ${selected ? 'is-selected' : ''}`}
      style={{
        left: `${x * 100}%`,
        top: `${y * 100}%`,
        transform: `translate(-50%, -100%) scale(${1 / scale})`,
      }}
      aria-label={`Item ${number}, ${title}, ${appearance.label}`}
      aria-pressed={selected ?? false}
      title={`#${number} ${title} · ${appearance.label}`}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        onSelect();
      }}
    >
      <svg width="30" height="40" viewBox="0 0 30 40" aria-hidden>
        <path
          d="M15 39C12 33 1 25 1 15a14 14 0 1 1 28 0c0 10-11 18-14 24Z"
          fill={appearance.color}
          stroke="#FFF"
          strokeWidth="1.5"
        />
        <text
          x="15"
          y="18"
          textAnchor="middle"
          fontSize={number > 99 ? 10 : 12}
          fill={appearance.text}
          fontWeight="700"
        >
          {number}
        </text>
        <circle cx="25" cy="5" r="7" fill="white" stroke="#000" />
        <text x="25" y="8" textAnchor="middle" fontSize="11" fill="#000">
          {appearance.symbol}
        </text>
      </svg>
    </button>
  );
}

export function PinLegend() {
  return (
    <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm" aria-label="Pin status legend">
      {(['open', 'in_progress', 'ready_for_review', 'closed'] as const).map((status) => (
        <span key={status} className="inline-flex items-center gap-2">
          <span
            aria-hidden
            className="inline-flex size-5 items-center justify-center rounded-full border border-black text-xs"
            style={{ background: PIN_STATUSES[status].color, color: PIN_STATUSES[status].text }}
          >
            {PIN_STATUSES[status].symbol}
          </span>
          {status === 'closed' ? 'Closed / Completed' : PIN_STATUSES[status].label}
        </span>
      ))}
    </div>
  );
}
