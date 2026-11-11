import { describe, expect, it } from 'vitest';
import { assignedFor, relativeDate } from '../../mocks/data';
import { workTrendsFor } from '../../mocks/workTrends';
import { chartDate, workTrendsSchema } from './workTrends';

describe('Work history', () => {
  it.each(['dana', 'marcus'])(
    'returns 14 chronological days and the current pending count for %s',
    (userId) => {
      const history = workTrendsSchema.parse(workTrendsFor(userId));
      expect(history.points).toHaveLength(14);
      expect(history.points[0].date).toBe(relativeDate(-13));
      expect(history.points.at(-1)?.date).toBe(relativeDate(0));
      expect(history.points.at(-1)?.pending).toBe(
        assignedFor(userId).filter((item) => item.status !== 'completed').length,
      );
    },
  );
  it('counts daily additions separately from unfinished work carried across days', () => {
    const { points } = workTrendsFor('dana');
    expect(points.reduce((sum, point) => sum + point.added, 0)).toBe(8);
    expect(points[1].added).toBe(1);
    expect(points[2].added).toBe(0);
    expect(points[2].pending).toBeLessThan(points[1].pending);
    expect(points.at(-1)).toMatchObject({ added: 1, pending: 5 });
  });
  it('rejects invalid counts, empty history, duplicate dates, and reversed dates', () => {
    const point = { date: '2026-10-09', added: 1, pending: 5 };
    for (const points of [
      [],
      [point, point],
      [point, { ...point, date: '2026-10-08' }],
      [{ ...point, added: -1 }],
      [{ ...point, pending: 1.5 }],
    ]) {
      expect(workTrendsSchema.safeParse({ points }).success).toBe(false);
    }
  });
  it('formats calendar dates without shifting the day through UTC', () => {
    expect(chartDate('2026-10-09')).toBe('Oct 9');
  });
});
