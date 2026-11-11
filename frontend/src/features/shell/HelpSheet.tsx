import type { ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { XIcon } from '@phosphor-icons/react';
import { IconButton } from '../../components/IconButton';
import { helpContent } from './helpContent';

export function HelpSheet({
  screen = 'dashboard',
  trigger,
}: {
  screen?: string;
  trigger: ReactNode;
}) {
  const content = helpContent[screen] ?? helpContent.dashboard;
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-30 bg-ink/40" />
        <Dialog.Content
          aria-describedby={undefined}
          className="help-sheet fixed inset-y-0 right-0 z-40 w-full overflow-y-auto bg-paper p-6 shadow-overlay sm:w-[400px]"
        >
          <div className="mb-6 flex items-center justify-between gap-3">
            <Dialog.Title className="t-h2">Help: {content.name}</Dialog.Title>
            <Dialog.Close asChild>
              <IconButton label="Close help">
                <XIcon size={24} weight="bold" aria-hidden />
              </IconButton>
            </Dialog.Close>
          </div>
          <ul className="t-body grid max-w-[70ch] list-disc gap-5 pl-5">
            {content.paragraphs.map((paragraph) => (
              <li key={paragraph}>{paragraph}</li>
            ))}
          </ul>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
