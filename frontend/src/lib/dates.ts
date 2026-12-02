import type { AssignedItem, ItemStatus, Priority } from './types';

/** Local calendar date as 'YYYY-MM-DD'. Due dates are dates, not timestamps. */
export function toISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function daysBetween(fromISO: string, toISO: string): number {
  const [fy, fm, fd] = fromISO.split('-').map(Number);
  const [ty, tm, td] = toISO.split('-').map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000);
}

/** SRS BR "Due Dates": overdue when the due date has passed and the work is unfinished (Open or
 * In progress). Items waiting for review or closed are never overdue. Due today is not overdue. */
export function isOverdue(dueDate: string | null, status: ItemStatus, today: Date = new Date()): boolean {
  if (!dueDate || (status !== 'open' && status !== 'in_progress')) return false;
  return daysBetween(dueDate, toISODate(today)) > 0;
}

export function daysOverdue(dueDate: string, today: Date = new Date()): number {
  return Math.max(0, daysBetween(dueDate, toISODate(today)));
}

/** Copy for the due line. No em dashes, no relative words beyond today/tomorrow. */
export function dueLabel(dueDate: string | null, status: ItemStatus, today: Date = new Date()): string {
  if (!dueDate) return 'No due date';
  if (isOverdue(dueDate, status, today)) {
    const n = daysOverdue(dueDate, today);
    return `Overdue by ${n} ${n === 1 ? 'day' : 'days'}`;
  }
  const diff = daysBetween(toISODate(today), dueDate);
  if (diff === 0) return 'Due today';
  if (diff === 1) return 'Due tomorrow';
  const [y, m, d] = dueDate.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const sameYear = y === today.getFullYear();
  return `Due ${date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })}`;
}

const PRIORITY_RANK: Record<Priority, number> = { critical: 0, high: 1, medium: 2, low: 3 };

/** "Assigned to you" order: most overdue first, then soonest due, then no due date; ties by priority, then item number. */
export function sortAssigned(items: AssignedItem[], today: Date = new Date()): AssignedItem[] {
  const key = (i: AssignedItem) => {
    const overdue = isOverdue(i.due_date, i.status, today);
    return {
      bucket: overdue ? 0 : i.due_date ? 1 : 2,
      days: i.due_date ? daysBetween(toISODate(today), i.due_date) : Number.POSITIVE_INFINITY,
    };
  };
  return [...items].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    if (ka.bucket !== kb.bucket) return ka.bucket - kb.bucket;
    if (ka.days !== kb.days) return ka.days - kb.days; // more negative = more overdue = first
    if (PRIORITY_RANK[a.priority] !== PRIORITY_RANK[b.priority]) return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    return a.item_number - b.item_number;
  });
}

/** Page header sentence for the dashboard. */
export function summarySentence(activeCount: number, overdueCount: number): string {
  if (activeCount === 0) return 'Nothing is assigned to you right now.';
  const items = activeCount === 1 ? '1 item needs you.' : `${activeCount} items need you.`;
  if (overdueCount === 0) return items;
  return `${items} ${overdueCount === 1 ? '1 is overdue.' : `${overdueCount} are overdue.`}`;
}
