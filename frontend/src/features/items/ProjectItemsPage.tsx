import { Link, useSearchParams } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader';
import { ErrorState } from '../../components/ErrorState';
import { EmptyState } from '../../components/EmptyState';
import { StatusChip } from '../../components/StatusChip';
import { OverdueTag } from '../../components/OverdueTag';
import { PinHead } from '../../components/PinGlyph';
import { CATEGORY_LABEL, PRIORITY_LABEL, STATUS_LABEL } from '../../lib/types';
import type { ProjectSummary } from '../../lib/types';
import { daysOverdue, dueLabel } from '../../lib/dates';
import { categories, useProjectItems } from './api';
import { Button } from '../../components/Button';
import { projectPermissions } from '../../lib/permissions';
import { PunchListExportDialog } from '../reports/PunchListExportDialog';
import '../drawings/viewer.css';

const selectClass = 'min-h-11 rounded-control border border-field bg-paper px-3';

// SRS 4.11.1-4.11.3: filter by status, category, priority, and overdue; keyword search; sort.
export function ProjectItemsPage({ project }: { project: ProjectSummary }) {
  const [params, setParams] = useSearchParams();
  const filters = {
    status: params.get('status') ?? '',
    category: params.get('category') ?? '',
    priority: params.get('priority') ?? '',
    q: params.get('q') ?? '',
    overdue: params.get('overdue') === 'true',
    sort: params.get('sort') ?? 'item_number',
  };
  const query = useProjectItems(project.id, filters);
  const update = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  return (
    <div className="mx-auto max-w-[1100px] px-4 py-6 sm:px-6">
      <PageHeader
        kicker={project.name}
        title="Punch Items"
        actions={
          <div className="flex flex-wrap items-start gap-2">
            <PunchListExportDialog key={project.id} project={project} />
            {/* BR-01 / SRS 4.5.1: items are created on a drawing, where they get their pin. */}
            {projectPermissions(project).canCreateItems && !project.is_archived && (
              <div className="grid justify-items-end gap-1">
                <Button variant="primary" to={`/projects/${project.id}/drawings`}>
                  Add Items on a Drawing
                </Button>
                <p className="t-meta text-graphite">Open a drawing and use + Add Item.</p>
              </div>
            )}
          </div>
        }
      />
      {/* SCRUM-121: Admins see how many items wait for their review, one click from the list. */}
      {projectPermissions(project).canCloseItems && (
        <p className="mb-4">
          <button
            type="button"
            className="pending-review-link"
            aria-pressed={filters.status === 'ready_for_review'}
            onClick={() =>
              update('status', filters.status === 'ready_for_review' ? '' : 'ready_for_review')
            }
          >
            <span className="t-count">{project.counts.ready_for_review}</span> Pending Review
          </button>
        </p>
      )}
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm">
          Search items
          <input
            className={selectClass}
            value={filters.q}
            placeholder="Number, title, location"
            onChange={(event) => update('q', event.target.value)}
          />
        </label>
        <label className="grid gap-1 text-sm">
          Status
          <select
            className={selectClass}
            value={filters.status}
            onChange={(e) => update('status', e.target.value)}
          >
            <option value="">All statuses</option>
            {Object.entries(STATUS_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Category
          <select
            className={selectClass}
            value={filters.category}
            onChange={(e) => update('category', e.target.value)}
          >
            <option value="">All categories</option>
            {categories.map((value) => (
              <option key={value} value={value}>
                {CATEGORY_LABEL[value]}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Priority
          <select
            className={selectClass}
            value={filters.priority}
            onChange={(e) => update('priority', e.target.value)}
          >
            <option value="">All priorities</option>
            {Object.entries(PRIORITY_LABEL).map(([value, label]) => (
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
            value={filters.sort}
            onChange={(e) => update('sort', e.target.value)}
          >
            <option value="item_number">Item number</option>
            <option value="due_date">Due date</option>
            <option value="-priority">Priority</option>
            <option value="-created_at">Newest</option>
          </select>
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-5"
            checked={filters.overdue}
            onChange={(e) => update('overdue', e.target.checked ? 'true' : '')}
          />
          Overdue only
        </label>
      </div>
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
            </p>
            <ul>
              {query.data.items.map((item) => (
                <li key={item.id} className="border-b border-rule last:border-0">
                  <Link
                    to={`/projects/${project.id}/items/${item.id}`}
                    aria-label={`Item ${item.item_number}, ${item.title}, ${STATUS_LABEL[item.status]}`}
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
                          {PRIORITY_LABEL[item.priority]} priority · {CATEGORY_LABEL[item.category]}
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
                        {[item.location, item.drawing?.name, item.assignee?.name ?? 'Unassigned']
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
