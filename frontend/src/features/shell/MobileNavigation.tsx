import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ListIcon, XIcon } from '@phosphor-icons/react';
import { IconButton } from '../../components/IconButton';
import { Sidebar } from './Sidebar';

export function MobileNavigation() {
  const [open, setOpen] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <IconButton label="Open navigation" className="mobile-navigation-trigger">
          <ListIcon size={24} aria-hidden />
        </IconButton>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-30 bg-ink/40" />
        <Dialog.Content
          aria-describedby={undefined}
          className="mobile-sidebar fixed inset-y-0 left-0 z-40 w-[min(300px,90vw)] bg-paper shadow-overlay"
        >
          <Dialog.Title className="sr-only">Navigation</Dialog.Title>
          <Dialog.Close asChild>
            <IconButton label="Close navigation" className="absolute top-3 right-2">
              <XIcon size={22} aria-hidden />
            </IconButton>
          </Dialog.Close>
          <Sidebar onNavigate={() => setOpen(false)} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
