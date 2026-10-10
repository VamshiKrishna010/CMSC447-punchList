import { relativeDate } from './data';
import type { WorkTrendPoint } from '../features/dashboard/workTrends';

// Demo assignment lifecycle events, not inferred history from today's snapshot.
// Each event is a work item added to this user's assignments and optionally completed.
// Unfinished events correspond to the existing assigned-item fixtures.
const history: Record<string, { added: number; completed?: number }[]> = {
  dana: [
    { added: -17 }, // #3
    { added: -12 }, // #14
    { added: -8 }, // #22
    { added: -4 }, // #7
    { added: 0 }, // #31
    { added: -15, completed: -11 },
    { added: -13, completed: -9 },
    { added: -10, completed: -6 },
    { added: -7, completed: -3 },
    { added: -2, completed: -1 },
  ],
  marcus: [
    { added: -10 }, // #9
    { added: -5 }, // #18
    { added: -1 }, // #19
    { added: -15, completed: -12 },
    { added: -9, completed: -6 },
    { added: -4, completed: -2 },
  ],
};

export function workTrendsFor(userId: string): { points: WorkTrendPoint[] } {
  const events = history[userId] ?? [];
  return {
    points: Array.from({ length: 14 }, (_, index) => {
      const offset = index - 13;
      return {
        date: relativeDate(offset),
        added: events.filter((event) => event.added === offset).length,
        pending: events.filter(
          (event) =>
            event.added <= offset && (event.completed === undefined || event.completed > offset),
        ).length,
      };
    }),
  };
}
