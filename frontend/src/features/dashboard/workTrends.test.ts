import { describe, expect, it } from 'vitest';
import { relativeDate } from '../../mocks/data';
import { trendsFor } from '../../mocks/workTrends';
import { chartDate, trendPointsSchema } from './workTrends';

describe('Work history', () => {
  it.each(['dana', 'marcus'])('returns 14 chronological days for %s', (userId) => {
    const points = trendPointsSchema.parse(trendsFor(userId));
    expect(points).toHaveLength(14);
    expect(points[0].date).toBe(relativeDate(-13));
    expect(points.at(-1)?.date).toBe(relativeDate(0));
  });
  it('counts additions and completions separately from work still open', () => {
    const points = trendsFor('dana');
    expect(points.reduce((sum, point) => sum + point.added, 0)).toBe(8);
    expect(points.reduce((sum, point) => sum + point.completed, 0)).toBe(5);
    expect(points.at(-1)).toMatchObject({ added: 1, open: 5 });
  });
  it('rejects invalid counts, empty history, duplicate dates, and reversed dates', () => {
    const point = { date: '2026-10-09', added: 1, open: 5, completed: 0 };
    for (const points of [
      [],
      [point, point],
      [point, { ...point, date: '2026-10-08' }],
      [{ ...point, added: -1 }],
      [{ ...point, open: 1.5 }],
      [{ date: point.date, added: 1, open: 1 }],
    ]) {
      expect(trendPointsSchema.safeParse(points).success).toBe(false);
    }
  });
  it('formats calendar dates without shifting the day through UTC', () => {
    expect(chartDate('2026-10-09')).toBe('Oct 9');
  });
});
