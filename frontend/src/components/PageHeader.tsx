import type { ReactNode } from 'react';

export function PageHeader({
  kicker,
  title,
  actions,
}: {
  kicker?: string;
  title: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {kicker && <p className="t-meta mb-2 text-graphite">{kicker}</p>}
        <h1 className="t-h1 max-sm:text-[1.5625rem]">{title}</h1>
      </div>
      {actions && <div className="flex shrink-0 flex-col sm:flex-row">{actions}</div>}
    </div>
  );
}
