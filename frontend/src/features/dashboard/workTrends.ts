import { z } from 'zod';

// One day of the dashboard's "Work over time" chart, across the items the user may see.
export const trendPointSchema = z.object({
  date: z.iso.date(),
  added: z.number().int().nonnegative(), // items that entered the user's view that day
  open: z.number().int().nonnegative(), // unfinished items at the end of that day
  completed: z.number().int().nonnegative(), // items completed that day
});

export const trendPointsSchema = z
  .array(trendPointSchema)
  .min(1)
  .refine(
    (points) => points.every((point, index) => index === 0 || point.date > points[index - 1].date),
    'Work history must contain unique dates in chronological order.',
  );

export type TrendPoint = z.infer<typeof trendPointSchema>;

export function chartDate(date: string) {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}
