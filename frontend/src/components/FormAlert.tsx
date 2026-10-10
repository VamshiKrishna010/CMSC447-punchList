import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { InfoIcon, WarningCircleIcon } from '@phosphor-icons/react';

export function FormAlert({
  children,
  tone = 'error',
  focus = false,
}: {
  children: ReactNode;
  tone?: 'error' | 'info';
  focus?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focus) ref.current?.focus();
  }, [focus, children]);
  const Icon = tone === 'info' ? InfoIcon : WarningCircleIcon;
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role={tone === 'info' ? 'status' : 'alert'}
      className="t-meta flex gap-2.5 rounded-control border-[1.5px] border-ink bg-paper p-3.5 text-ink"
    >
      <Icon size={20} weight="bold" aria-hidden className="shrink-0" />
      <div>{children}</div>
    </div>
  );
}
