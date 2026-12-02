import { describe, expect, it } from 'vitest';
import { dueLabel, isOverdue, sortAssigned, summarySentence } from './dates';
import type { AssignedItem } from './types';

const TODAY = new Date(2026, 9, 9); // Oct 9, 2026 (local)

const item = (n: number, due: string | null, status: AssignedItem['status'] = 'open', priority: AssignedItem['priority'] = 'medium'): AssignedItem => ({
  id: `i${n}`, project_id: 'p1', project_name: 'P', item_number: n, title: `Item ${n}`, status, priority,
  category: 'other', location: null, due_date: due, drawing: { id: 'd1', name: 'A-101' },
});

describe('isOverdue', () => {
  it('is false on the due date itself', () => expect(isOverdue('2026-10-09', 'open', TODAY)).toBe(false));
  it('is true the day after', () => expect(isOverdue('2026-10-08', 'in_progress', TODAY)).toBe(true));
  it('is never true for items in review or closed', () => {
    expect(isOverdue('2026-10-01', 'ready_for_review', TODAY)).toBe(false);
    expect(isOverdue('2026-10-01', 'closed', TODAY)).toBe(false);
  });
  it('is false without a due date', () => expect(isOverdue(null, 'open', TODAY)).toBe(false));
});

describe('dueLabel', () => {
  it('formats each case', () => {
    expect(dueLabel('2026-10-06', 'open', TODAY)).toBe('Overdue by 3 days');
    expect(dueLabel('2026-10-08', 'open', TODAY)).toBe('Overdue by 1 day');
    expect(dueLabel('2026-10-09', 'open', TODAY)).toBe('Due today');
    expect(dueLabel('2026-10-10', 'open', TODAY)).toBe('Due tomorrow');
    expect(dueLabel('2026-10-14', 'open', TODAY)).toBe('Due Oct 14');
    expect(dueLabel('2027-01-05', 'open', TODAY)).toBe('Due Jan 5, 2027');
    expect(dueLabel(null, 'open', TODAY)).toBe('No due date');
  });
});

describe('sortAssigned', () => {
  it('puts most overdue first, then soonest due, then undated', () => {
    const out = sortAssigned([item(3, null), item(31, '2026-10-14'), item(7, '2026-10-09'), item(22, '2026-10-08'), item(14, '2026-10-06')], TODAY);
    expect(out.map((i) => i.item_number)).toEqual([14, 22, 7, 31, 3]);
  });
  it('breaks ties by priority then number', () => {
    const out = sortAssigned([item(5, '2026-10-12', 'open', 'low'), item(4, '2026-10-12', 'open', 'critical'), item(2, '2026-10-12', 'open', 'critical')], TODAY);
    expect(out.map((i) => i.item_number)).toEqual([2, 4, 5]);
  });
});

describe('summarySentence', () => {
  it('reads naturally', () => {
    expect(summarySentence(0, 0)).toBe('Nothing is assigned to you right now.');
    expect(summarySentence(1, 0)).toBe('1 item needs you.');
    expect(summarySentence(5, 2)).toBe('5 items need you. 2 are overdue.');
    expect(summarySentence(3, 1)).toBe('3 items need you. 1 is overdue.');
  });
});
