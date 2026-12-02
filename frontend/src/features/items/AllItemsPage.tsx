import { Link, useSearchParams } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader';
import { ErrorState } from '../../components/ErrorState';
import { EmptyState } from '../../components/EmptyState';
import { StatusChip } from '../../components/StatusChip';
import { OverdueTag } from '../../components/OverdueTag';
import { PinHead } from '../../components/PinGlyph';
import { Button } from '../../components/Button';
import { PRIORITY_LABEL, STATUS_LABEL } from '../../lib/types';
import { daysOverdue, dueLabel } from '../../lib/dates';
import { useVisibleItems } from './api';

const selectClass = 'min-h-11 rounded-control border border-field bg-paper px-3';
const STATUS_OPTIONS = [
  ['', 'All statuses'],
  ['open,in_progress', 'Open or in progress'],
  ['open', STATUS_LABEL.open],
  ['in_progress', STATUS_LABEL.in_progress],
  ['ready_for_review', STATUS_LABEL.ready_for_review],
  ['closed', STATUS_LABEL.closed],
] as const;

// Items across all of my active projects (SRS 4.11). Each Dashboard card opens this page
// with the filter that produced its number, so the count here matches the card.
export function AllItemsPage() {
  const [params, setParams] = useSearchParams();
  const query = useVisibleItems(params);
  const update = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  const status = params.get('status') ?? '';
  const completedFrom = params.get('completed_from');
  return (
    <div className="mx-auto max-w-[1100px] px-4 py-6 sm:px-6">
      <PageHeader kicker="All your projects" title="Punch Items" />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm">
          Search items
          <input
            className={selectClass}
            value={params.get('q') ?? ''}
            placeholder="Number, title, location"
            onChange={(event) => update('q', event.target.value)}
          />
        </label>
        <label className="grid gap-1 text-sm">
          Status
          <select
            className={selectClass}
            value={STATUS_OPTIONS.some(([value]) => value === status) ? status : ''}
            onChange={(event) => update('status', event.target.value)}
          >
            {STATUS_OPTIONS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Sort by
          <select
            className={selectClass}
            value={params.get('sort') ?? 'due_date'}
            onChange={(event) => update('sort', event.target.value)}
          >
            <option value="due_date">Due date</option>
            <option value="-priority">Priority</option>
            <option value="-created_at">Newest</option>
          </select>
        </label>
        {(
          [
            ['assignee', 'me', 'Assigned to me'],
            ['overdue', 'true', 'Overdue only'],
            ['due', 'soon', 'Due today or tomorrow'],
          ] as const
        ).map(([key, value, label]) => (
          <label key={key} className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-5"
              checked={params.get(key) === value}
              onChange={(event) => update(key, event.target.checked ? value : '')}
            />
            {label}
          </label>
        ))}
      </div>
      {completedFrom && (
        <p className="t-meta mb-3 flex items-center gap-2 text-graphite">
          Completed since {completedFrom}.
          <Button variant="quiet" onClick={() => update('completed_from', '')}>
            Clear
          </Button>
        </p>
      )}
      <section aria-label="Punch items" className="rounded-tile border border-rule bg-paper">
        {query.isPending ? (
          <p role="status" className="p-5">
            Loading punch items…
          </p>
        ) : query.isError ? (
          <ErrorState message="Couldn't load punch items." refetch={query.refetch} />
        ) : !query.data.items.length ? (
          <EmptyState
            title="No items match"
            description="Change the filters or search to see more items."
          />
        ) : (
          <>
            <p className="t-meta border-b border-rule px-5 py-3 text-graphite">
              {query.data.total} {query.data.total === 1 ? 'item' : 'items'}
              {query.data.total > query.data.items.length &&
                `, showing the first ${query.data.items.length}`}
            </p>
            <ul>
              {query.data.items.map((item) => (
                <li key={item.id} className="border-b border-rule last:border-0">
                  <Link
                    to={`/projects/${item.project_id}/items/${item.id}`}
                    aria-label={`Item ${item.item_number}, ${item.title}, ${STATUS_LABEL[item.status]}, ${item.project_name ?? ''}`}
                    className="relative grid grid-cols-[36px_1fr] gap-3 py-3.5 pr-4 pl-5 hover:bg-hover"
                  >
                    {item.is_overdue && (
                      <span aria-hidden className="hazard absolute inset-y-0 left-0 w-1.5" />
                    )}
                    <PinHead number={item.item_number} status={item.status} />
                    <div className="min-w-0">
                      <p className="t-strong line-clamp-2">{item.title}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5">
                        <StatusChip status={item.status} />
                        <span className="t-meta text-graphite">
                          {PRIORITY_LABEL[item.priority]} priority
                        </span>
                        {item.is_overdue && item.due_date ? (
                          <OverdueTag days={daysOverdue(item.due_date)} />
                        ) : (
                          <span className="t-meta text-graphite">
                            {dueLabel(item.due_date, item.status)}
                          </span>
                        )}
                      </div>
                      <p className="t-meta mt-2 truncate text-graphite">
                        {[item.project_name, item.location, item.assignee?.name ?? 'Unassigned']
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
