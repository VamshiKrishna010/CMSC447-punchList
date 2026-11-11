import { EmptyState } from '../../components/EmptyState';
import { ErrorState } from '../../components/ErrorState';
import { Skeleton } from '../../components/Skeleton';
import { isOverdue, toISODate } from '../../lib/dates';
import { useAssigned, useWorkTrends } from './api';
import { WorkTrendsChart } from './WorkTrendsChart';

export function WorkTrendsPanel() {
  const trends = useWorkTrends();
  const assigned = useAssigned();
  const today = toISODate(new Date());
  const active = (assigned.data ?? []).filter((item) => item.status !== 'completed');
  const dueToday = active.filter((item) => item.due_date === today).length;
  const overdue = active.filter((item) => isOverdue(item.due_date, item.status)).length;
  const points = trends.data?.points ?? [];
  const added = points.reduce((sum, point) => sum + point.added, 0);
  const pending = points.at(-1)?.pending ?? 0;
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
            Your assigned work across projects, over the last 14 days.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          {assigned.isSuccess ? (
            <>
              <span>
                <strong>{dueToday}</strong> due today
              </span>
              <span className="inline-flex items-center gap-1.5">
                {overdue > 0 && (
                  <span aria-hidden className="hazard-fine size-3 border border-ink" />
                )}
                <strong>{overdue}</strong> overdue
              </span>
            </>
          ) : (
            <span className="text-graphite">
              {assigned.isError ? 'Due counts unavailable' : 'Loading due counts…'}
            </span>
          )}
        </div>
      </div>
      {trends.isPending ? (
        <div role="status" aria-label="Loading work history" className="p-4">
          <Skeleton className="h-72" />
        </div>
      ) : trends.isError ? (
        <ErrorState
          message="Couldn't load your work history. Check your connection and try again."
          refetch={trends.refetch}
        />
      ) : !points.some((point) => point.added || point.pending) ? (
        <EmptyState
          title="No work activity yet"
          description="Items added to your work and items still pending will appear here."
        />
      ) : (
        <div className="p-4">
          <p className="t-meta mb-4 text-graphite">
            <strong className="font-semibold text-ink">{added}</strong> added in 14 days.{' '}
            <strong className="font-semibold text-ink">{pending}</strong> still pending.
          </p>
          <WorkTrendsChart points={points} />
        </div>
      )}
    </section>
  );
}
