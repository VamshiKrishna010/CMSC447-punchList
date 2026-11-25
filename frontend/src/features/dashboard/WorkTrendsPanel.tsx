import { EmptyState } from '../../components/EmptyState';
import { WorkTrendsChart } from './WorkTrendsChart';
import type { Dashboard } from './api';

export function WorkTrendsPanel({
  points,
  summary,
}: {
  points: Dashboard['trends'];
  summary: Dashboard['summary'];
}) {
  const added = points.reduce((sum, point) => sum + point.added, 0);
  const completed = points.reduce((sum, point) => sum + point.completed, 0);
  const open = points.at(-1)?.open ?? 0;
  return (
    <section
      aria-labelledby="work-trends-heading"
      className="mb-6 rounded-tile border border-rule bg-paper"
    >
      <div className="flex flex-col justify-between gap-3 border-b border-rule p-4 sm:flex-row sm:items-center">
        <div>
          <h2 id="work-trends-heading" className="t-h2">
            Work over time
          </h2>
          <p className="t-meta mt-1 text-graphite">
            Items you can see across your projects, over the last {points.length} days.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          <span>
            <strong>{summary.due_soon}</strong> due soon
          </span>
          <span className="inline-flex items-center gap-1.5">
            {summary.overdue > 0 && (
              <span aria-hidden className="hazard-fine size-3 border border-ink" />
            )}
            <strong>{summary.overdue}</strong> overdue
          </span>
        </div>
      </div>
      {!points.some((point) => point.added || point.open || point.completed) ? (
        <EmptyState
          title="No work activity yet"
          description="Items added, still open, and completed across your projects will appear here."
        />
      ) : (
        <div className="p-4">
          <p className="t-meta mb-4 text-graphite">
            <strong className="font-semibold text-ink">{added}</strong> added,{' '}
            <strong className="font-semibold text-ink">{completed}</strong> completed in{' '}
            {points.length} days. <strong className="font-semibold text-ink">{open}</strong> still
            open.
          </p>
          <WorkTrendsChart points={points} />
        </div>
      )}
    </section>
  );
}
