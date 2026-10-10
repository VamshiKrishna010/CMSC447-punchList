import { useState } from 'react';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { ErrorState } from '../../components/ErrorState';
import { SegmentedControl } from '../../components/SegmentedControl';
import { Skeleton } from '../../components/Skeleton';
import { isOverdue, sortAssigned } from '../../lib/dates';
import { useAssigned } from './api';
import { AssignedRow } from './AssignedRow';

type Filter = 'all' | 'overdue' | 'open' | 'in_progress';
const filters: Filter[] = ['all', 'overdue', 'open', 'in_progress'];
export function AssignedPanel() {
  const query = useAssigned();
  const [filter, setFilter] = useState<Filter>(() => {
    try {
      const saved = sessionStorage.getItem('punchlist-assigned-filter');
      return filters.includes(saved as Filter) ? (saved as Filter) : 'all';
    } catch {
      return 'all';
    }
  });
  const active = sortAssigned((query.data ?? []).filter((item) => item.status !== 'completed'));
  const counts = {
    all: active.length,
    overdue: active.filter((item) => isOverdue(item.due_date, item.status)).length,
    open: active.filter((item) => item.status === 'open').length,
    in_progress: active.filter((item) => item.status === 'in_progress').length,
  };
  const visible = active.filter(
    (item) =>
      filter === 'all' ||
      (filter === 'overdue' ? isOverdue(item.due_date, item.status) : item.status === filter),
  );
  return (
    <section
      aria-labelledby="assigned-heading"
      className="self-start rounded-tile border border-rule bg-paper"
    >
      <div className="flex items-baseline justify-between px-4 pt-3 pb-2">
        <h2 id="assigned-heading" className="t-h2">
          Assigned to you
        </h2>
        <Button to="/my-items" variant="quiet">
          See all
        </Button>
      </div>
      {query.isPending ? (
        <div role="status" aria-label="Loading assigned items" className="grid gap-3 p-4">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : query.isError ? (
        <ErrorState
          message="Couldn't load your assigned items. Check your connection and try again."
          refetch={query.refetch}
        />
      ) : !active.length ? (
        <EmptyState
          title="Nothing assigned to you"
          description="Items you're responsible for, across all your projects, show up here."
        />
      ) : (
        <>
          <div className="px-4 pb-4">
            <SegmentedControl
              label="Filter assigned items"
              value={filter}
              options={[
                { value: 'all', label: 'All', count: counts.all },
                { value: 'overdue', label: 'Overdue', count: counts.overdue },
                { value: 'open', label: 'Open', count: counts.open },
                { value: 'in_progress', label: 'In progress', count: counts.in_progress },
              ]}
              onChange={(value) => {
                setFilter(value);
                try {
                  sessionStorage.setItem('punchlist-assigned-filter', value);
                } catch {
                  /* Filtering still works when storage is unavailable. */
                }
              }}
            />
          </div>
          {!visible.length ? (
            <EmptyState
              title={
                filter === 'overdue'
                  ? 'No overdue items.'
                  : filter === 'open'
                    ? 'No open items.'
                    : 'No items in progress.'
              }
              action={
                <Button
                  variant="quiet"
                  onClick={() => {
                    setFilter('all');
                    try {
                      sessionStorage.setItem('punchlist-assigned-filter', 'all');
                    } catch {
                      /* Optional preference. */
                    }
                  }}
                >
                  Show all
                </Button>
              }
            />
          ) : (
            <ul>
              {visible.slice(0, 6).map((item, index) => (
                <li
                  key={item.id}
                  className={`border-t border-rule ${index >= 5 ? 'hidden lg:block' : index >= 3 ? 'hidden sm:block' : ''}`}
                >
                  <AssignedRow item={item} />
                </li>
              ))}
            </ul>
          )}
          {visible.length > 3 && (
            <div
              className={`border-t border-rule px-4 ${visible.length > 6 ? '' : visible.length > 5 ? 'lg:hidden' : 'sm:hidden'}`}
            >
              <Button variant="quiet" to="/my-items">
                See all {visible.length} items
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
