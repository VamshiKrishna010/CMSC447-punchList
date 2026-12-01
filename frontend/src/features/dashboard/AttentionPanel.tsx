import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { AssignedRow } from './AssignedRow';
import type { AttentionItem } from './api';

// Overdue and due-soon items across my projects: mine first, then most overdue first.
export function AttentionPanel({ items, total }: { items: AttentionItem[]; total: number }) {
  return (
    <section
      aria-labelledby="attention-heading"
      className="self-start rounded-tile border border-rule bg-paper"
    >
      <div className="flex items-baseline justify-between px-4 pt-3 pb-2">
        <h2 id="attention-heading" className="t-h2">
          Overdue and due soon <span className="font-medium text-graphite">{total}</span>
        </h2>
        <Button to="/items?overdue=true" variant="quiet">
          See overdue
        </Button>
      </div>
      {!items.length ? (
        <EmptyState
          title="Nothing overdue or due soon"
          description="Items past their due date, or due today or tomorrow, show up here."
        />
      ) : (
        <>
          <ul>
            {items.map((item) => (
              <li key={item.id} className="border-t border-rule">
                <AssignedRow
                  item={item}
                  ownerLabel={
                    item.is_mine
                      ? 'assigned to you'
                      : item.assignee_name
                        ? `assigned to ${item.assignee_name}`
                        : 'unassigned'
                  }
                  owner={
                    item.is_mine ? (
                      <span className="rounded-control border border-ink px-1.5 font-semibold text-ink">
                        Yours
                      </span>
                    ) : (
                      (item.assignee_name ?? 'Unassigned')
                    )
                  }
                />
              </li>
            ))}
          </ul>
          {total > items.length && (
            <div className="border-t border-rule px-4">
              <Button variant="quiet" to="/items?due=soon">
                See items due soon
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
