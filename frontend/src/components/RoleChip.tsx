import { ROLE_LABEL } from '../lib/types';
import type { ProjectRole } from '../lib/types';

export function RoleChip({ role }: { role: ProjectRole }) {
  return (
    <span className="wdth-87 inline-flex h-6 shrink-0 items-center rounded-full border border-ink px-2.5 text-[0.8125rem] font-semibold text-ink">
      {ROLE_LABEL[role]}
    </span>
  );
}
