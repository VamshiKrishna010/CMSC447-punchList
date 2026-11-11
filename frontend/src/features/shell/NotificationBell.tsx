import { useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { BellIcon } from '@phosphor-icons/react';
import { IconButton } from '../../components/IconButton';
import { useNotifications } from './api';
import { NotificationList } from './NotificationList';

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const { data } = useNotifications();
  const unread = data?.unread_count ?? 0;
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <IconButton
          tone="dark"
          label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
          className="relative"
        >
          <BellIcon size={24} weight="bold" aria-hidden />
          {unread > 0 && (
            <span
              aria-hidden
              className="absolute top-0 right-0 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-ink bg-gold px-1 text-xs font-bold text-ink"
            >
              {unread > 9 ? '9+' : unread}
            </span>
          )}
        </IconButton>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={8}
          collisionPadding={8}
          aria-label="Notifications"
          className="floating-overlay z-20 max-h-[70vh] w-[380px] max-w-[calc(100vw-16px)] overflow-auto rounded-overlay bg-paper text-ink shadow-overlay"
        >
          <NotificationList onNavigate={() => setOpen(false)} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
