import type { ReactNode } from 'react';

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="p-4">
      <svg viewBox="0 0 40 48" width="40" height="48" aria-hidden className="mb-3 text-plan">
        <path
          d="M20 46 C17 41 5 31 5 19 A15 15 0 1 1 35 19 C35 31 23 41 20 46 Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        />
        <circle cx="20" cy="19" r="5.5" fill="none" stroke="currentColor" strokeWidth="2" />
      </svg>
      <h3 className="t-strong">{title}</h3>
      {description && <p className="t-meta mt-2 max-w-[60ch] text-graphite">{description}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}
