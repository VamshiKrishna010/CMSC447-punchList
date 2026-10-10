import { ClockCountdownIcon } from '@phosphor-icons/react';

export function OverdueTag({ days }: { days: number }) {
  return (
    <span className="inline-flex items-center gap-1 text-sm font-bold text-ink">
      <ClockCountdownIcon size={16} weight="bold" aria-hidden />
      Overdue by {days} {days === 1 ? 'day' : 'days'}
    </span>
  );
}
