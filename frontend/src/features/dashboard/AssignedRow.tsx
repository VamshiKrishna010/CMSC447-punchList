import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { AssignedItem } from '../../lib/types';
import { STATUS_LABEL, PRIORITY_LABEL } from '../../lib/types';
import { daysOverdue, dueLabel, isOverdue } from '../../lib/dates';
import { PinHead } from '../../components/PinGlyph';
import { StatusChip } from '../../components/StatusChip';
import { OverdueTag } from '../../components/OverdueTag';

export function AssignedRow({
  item,
  owner,
  ownerLabel,
}: {
  item: AssignedItem;
  owner?: ReactNode;
  ownerLabel?: string;
}) {
  const overdue = isOverdue(item.due_date, item.status);
  return (
    <Link
      to={`/projects/${item.project_id}/items/${item.id}`}
      aria-label={`Item ${item.item_number}, ${item.title}, ${STATUS_LABEL[item.status]}, ${dueLabel(item.due_date, item.status)}, ${item.project_name}${ownerLabel ? `, ${ownerLabel}` : ''}`}
      className="relative grid grid-cols-[36px_1fr] gap-3 py-3.5 pr-4 pl-5 hover:bg-hover"
    >
      {overdue && <span aria-hidden className="hazard absolute inset-y-0 left-0 w-1.5" />}
      <PinHead number={item.item_number} status={item.status} />
      <div className="min-w-0">
        <p className="t-strong line-clamp-2">{item.title}</p>
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <StatusChip status={item.status} />
          <span className="t-meta text-graphite">{PRIORITY_LABEL[item.priority]} priority</span>
          {overdue && item.due_date ? (
            <OverdueTag days={daysOverdue(item.due_date)} />
          ) : (
            <span className="t-meta text-graphite">{dueLabel(item.due_date, item.status)}</span>
          )}
        </div>
        <div className="t-meta mt-2 flex min-w-0 items-center gap-2 text-graphite">
          {item.location && (
            <>
              <span className="max-w-[60%] shrink-0 truncate">{item.location}</span>
              <span aria-hidden className="h-3 w-px shrink-0 bg-rule" />
            </>
          )}
          <span className="truncate">{item.project_name}</span>
          {owner && (
            <>
              <span aria-hidden className="h-3 w-px shrink-0 bg-rule" />
              <span className="shrink-0">{owner}</span>
            </>
          )}
        </div>
      </div>
    </Link>
  );
}
