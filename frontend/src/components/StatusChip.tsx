import {
  CheckCircleIcon,
  CircleHalfIcon,
  CircleIcon,
  SealQuestionIcon,
} from '@phosphor-icons/react';
import { STATUS_LABEL } from '../lib/types';
import type { ItemStatus } from '../lib/types';

const styles = {
  open: 'bg-open-wash text-open-ink',
  in_progress: 'bg-progress-wash text-progress-ink',
  ready_for_review: 'bg-review-wash text-review-ink',
  closed: 'bg-closed-wash text-closed-ink',
};
// Text label plus color plus icon, so status never depends on color alone (SCRUM-89 scenario 7).
const icons = {
  open: CircleIcon,
  in_progress: CircleHalfIcon,
  ready_for_review: SealQuestionIcon,
  closed: CheckCircleIcon,
};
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
