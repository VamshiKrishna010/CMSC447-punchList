import { CheckCircleIcon, CircleHalfIcon, CircleIcon } from '@phosphor-icons/react';
import { STATUS_LABEL } from '../lib/types';
import type { ItemStatus } from '../lib/types';

const styles = {
  open: 'bg-open-wash text-open-ink',
  in_progress: 'bg-progress-wash text-progress-ink',
  completed: 'bg-done-wash text-done-ink',
};
const icons = { open: CircleIcon, in_progress: CircleHalfIcon, completed: CheckCircleIcon };
export function StatusChip({ status }: { status: ItemStatus }) {
  const Icon = icons[status];
  return (
    <span
      className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-sm font-semibold ${styles[status]}`}
    >
      <Icon size={16} weight="bold" aria-hidden />
      {STATUS_LABEL[status]}
    </span>
  );
}
