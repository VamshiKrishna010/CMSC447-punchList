import { ArrowClockwiseIcon, WarningCircleIcon } from '@phosphor-icons/react';
import { Button } from './Button';

export function ErrorState({ message, refetch }: { message: string; refetch: () => unknown }) {
  return (
    <div role="alert" className="grid justify-items-start gap-3 p-4">
      <WarningCircleIcon size={24} weight="bold" aria-hidden />
      <p className="t-meta max-w-[60ch]">{message}</p>
      <Button
        onClick={() => void refetch()}
        icon={<ArrowClockwiseIcon size={20} weight="bold" aria-hidden />}
      >
        Try again
      </Button>
    </div>
  );
}
