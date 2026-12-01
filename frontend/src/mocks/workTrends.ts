import { relativeDate } from './data';
import type { TrendPoint } from '../features/dashboard/workTrends';

// Mock-mode only (npm run dev and tests): demo item lifecycle events for the dashboard chart.
// The real chart is replayed from activity history by the backend (services/trends.py).
const history: Record<string, { added: number; completed?: number }[]> = {
  dana: [
    { added: -17 },
    { added: -12 },
    { added: -8 },
    { added: -4 },
    { added: 0 },
    { added: -15, completed: -11 },
    { added: -13, completed: -9 },
    { added: -10, completed: -6 },
    { added: -7, completed: -3 },
    { added: -2, completed: -1 },
  ],
  marcus: [
    { added: -10 },
    { added: -5 },
    { added: -1 },
    { added: -15, completed: -12 },
    { added: -9, completed: -6 },
    { added: -4, completed: -2 },
  ],
};

export function trendsFor(userId: string, days = 14): TrendPoint[] {
  const events = history[userId] ?? [];
  return Array.from({ length: days }, (_, index) => {
    const offset = index - (days - 1);
    return {
      date: relativeDate(offset),
      added: events.filter((event) => event.added === offset).length,
      open: events.filter(
        (event) =>
          event.added <= offset && (event.completed === undefined || event.completed > offset),
      ).length,
      completed: events.filter((event) => event.completed === offset).length,
    };
  });
}
