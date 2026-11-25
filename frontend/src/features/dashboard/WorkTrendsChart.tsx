import { useEffect, useId, useRef, useState } from 'react';
import { CaretLeftIcon, CaretRightIcon } from '@phosphor-icons/react';
import { IconButton } from '../../components/IconButton';
import { chartDate } from './workTrends';
import type { TrendPoint } from './workTrends';

export function WorkTrendsChart({ points }: { points: TrendPoint[] }) {
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [width, setWidth] = useState(600);
  const container = useRef<HTMLDivElement>(null);
  const helpId = useId();
  useEffect(() => {
    if (!container.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.max(260, entry.contentRect.width)),
    );
    observer.observe(container.current);
    return () => observer.disconnect();
  }, []);
  const matching = points.findIndex((point) => point.date === selectedDate);
  const selected = matching >= 0 ? matching : points.length - 1;
  const point = points[selected];
  const choose = (index: number) =>
    setSelectedDate(points[Math.max(0, Math.min(points.length - 1, index))].date);
  const left = 32;
  const right = width - 20;
  const top = 16;
  const bottom = 186;
  const step = Math.max(
    1,
    Math.ceil(Math.max(...points.flatMap((p) => [p.added, p.open, p.completed])) / 4),
  );
  const ceiling = step * 4;
  const x = (index: number) =>
    points.length === 1
      ? (left + right) / 2
      : left + (index / (points.length - 1)) * (right - left);
  const y = (value: number) => bottom - (value / ceiling) * (bottom - top);
  const line = (key: 'added' | 'open' | 'completed') =>
    points.map((p, index) => `${index === 0 ? 'M' : 'L'}${x(index)},${y(p[key])}`).join(' ');
  const labelIndexes = [
    ...new Set([
      0,
      ...(width >= 500 ? [3, 6, 9] : [Math.floor((points.length - 1) / 2)]),
      points.length - 1,
    ]),
  ].filter((index) => index < points.length);

  return (
    <>
      <div
        className="mb-1 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm font-semibold"
        aria-label="Chart legend"
      >
        <span className="inline-flex items-center gap-2">
          <svg width="28" height="12" aria-hidden className="text-ink">
            <path d="M0 6H28" stroke="currentColor" strokeWidth="2.5" />
            <circle cx="14" cy="6" r="3" fill="currentColor" />
          </svg>
          Added
        </span>
        <span className="inline-flex items-center gap-2 text-graphite">
          <svg width="28" height="12" aria-hidden>
            <path d="M0 6H28" stroke="currentColor" strokeWidth="2.5" strokeDasharray="5 3" />
            <rect x="11" y="3" width="6" height="6" fill="currentColor" />
          </svg>
          Still open
        </span>
        <span className="inline-flex items-center gap-2 text-done">
          <svg width="28" height="12" aria-hidden>
            <path d="M0 6H28" stroke="currentColor" strokeWidth="2.5" strokeDasharray="2 3" />
            <path d="M14 1L19 6L14 11L9 6Z" fill="currentColor" />
          </svg>
          Completed
        </span>
      </div>
      <div
        ref={container}
        role="slider"
        tabIndex={0}
        aria-label="Inspect work history"
        aria-describedby={helpId}
        aria-orientation="horizontal"
        aria-valuemin={0}
        aria-valuemax={points.length - 1}
        aria-valuenow={selected}
        aria-valuetext={`${chartDate(point.date)}: ${point.added} added, ${point.open} still open, ${point.completed} completed`}
        className="touch-pan-y rounded-control"
        onKeyDown={(event) => {
          if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
            event.preventDefault();
            choose(
              event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? points.length - 1
                  : selected + (event.key === 'ArrowLeft' ? -1 : 1),
            );
          }
        }}
        onPointerMove={(event) => {
          if (event.pointerType !== 'mouse') return;
          const rect = event.currentTarget.getBoundingClientRect();
          choose(
            Math.round(((event.clientX - rect.left - left) / (right - left)) * (points.length - 1)),
          );
        }}
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          choose(
            Math.round(((event.clientX - rect.left - left) / (right - left)) * (points.length - 1)),
          );
          event.currentTarget.focus();
        }}
      >
        <svg
          viewBox={`0 0 ${width} 220`}
          width="100%"
          height="220"
          aria-hidden
          className="block overflow-visible"
        >
          {[0, 1, 2, 3, 4].map((tick) => (
            <g key={tick}>
              <line
                x1={left}
                y1={y(tick * step)}
                x2={right}
                y2={y(tick * step)}
                stroke="var(--color-rule)"
              />
              <text
                x={left - 10}
                y={y(tick * step)}
                textAnchor="end"
                dominantBaseline="central"
                className="t-label fill-graphite"
              >
                {tick * step}
              </text>
            </g>
          ))}
          {labelIndexes.map((index) => (
            <text
              key={index}
              x={x(index)}
              y="211"
              textAnchor={index === 0 ? 'start' : index === points.length - 1 ? 'end' : 'middle'}
              className="t-label fill-graphite"
            >
              {chartDate(points[index].date)}
            </text>
          ))}
          <line
            x1={x(selected)}
            x2={x(selected)}
            y1={top}
            y2={bottom}
            stroke="var(--color-field)"
            strokeDasharray="3 4"
          />
          <path
            d={line('completed')}
            fill="none"
            stroke="var(--color-done)"
            strokeWidth="2.5"
            strokeDasharray="2 3"
            strokeLinejoin="round"
          />
          <path
            d={line('open')}
            fill="none"
            stroke="var(--color-graphite)"
            strokeWidth="2.5"
            strokeDasharray="6 4"
            strokeLinejoin="round"
          />
          <path
            d={line('added')}
            fill="none"
            stroke="var(--color-ink)"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          {points.map((p, index) => (
            <g key={p.date}>
              <path
                d={`M${x(index)} ${y(p.completed) - 4}l4 4l-4 4l-4 -4Z`}
                fill="var(--color-done)"
              />
              <rect
                x={x(index) - 3}
                y={y(p.open) - 3}
                width="6"
                height="6"
                fill="var(--color-graphite)"
              />
              <circle cx={x(index)} cy={y(p.added)} r="3" fill="var(--color-ink)" />
            </g>
          ))}
          <rect
            x={x(selected) - 5}
            y={y(point.open) - 5}
            width="10"
            height="10"
            fill="var(--color-paper)"
            stroke="var(--color-graphite)"
            strokeWidth="2"
          />
          <circle
            cx={x(selected)}
            cy={y(point.added)}
            r="5"
            fill="var(--color-paper)"
            stroke="var(--color-ink)"
            strokeWidth="2"
          />
        </svg>
      </div>
      <div className="mt-2 flex items-center justify-between gap-2 border-t border-rule pt-2">
        <IconButton
          label="Previous chart day"
          aria-disabled={selected === 0}
          onClick={() => choose(selected - 1)}
        >
          <CaretLeftIcon size={20} weight="bold" aria-hidden />
        </IconButton>
        <p
          className="t-meta flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-center"
          aria-live="polite"
        >
          <span className="font-semibold">{chartDate(point.date)}</span>
          <span>{point.added} added</span>
          <span>{point.open} still open</span>
          <span>{point.completed} completed</span>
        </p>
        <IconButton
          label="Next chart day"
          aria-disabled={selected === points.length - 1}
          onClick={() => choose(selected + 1)}
        >
          <CaretRightIcon size={20} weight="bold" aria-hidden />
        </IconButton>
      </div>
      <p id={helpId} className="t-meta mt-1 text-graphite">
        Tap a day or use the arrow keys to inspect. Still open is the unfinished count at each day's
        end.
      </p>
    </>
  );
}
