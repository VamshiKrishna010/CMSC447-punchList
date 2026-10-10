import { z } from 'zod';

export const workTrendPointSchema = z.object({
  date: z.iso.date(),
  added: z.number().int().nonnegative(),
  pending: z.number().int().nonnegative(),
});

export const workTrendsSchema = z.object({
  points: z
    .array(workTrendPointSchema)
    .min(1)
    .refine(
      (points) =>
        points.every((point, index) => index === 0 || point.date > points[index - 1].date),
      'Work history must contain unique dates in chronological order.',
    ),
});

export type WorkTrendPoint = z.infer<typeof workTrendPointSchema>;

export function chartDate(date: string) {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}
