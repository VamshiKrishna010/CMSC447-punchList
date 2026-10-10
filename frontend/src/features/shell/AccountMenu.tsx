import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Link, useNavigate } from 'react-router-dom';
import { SignOutIcon, UserCircleIcon } from '@phosphor-icons/react';
import { useAuth } from '../auth/AuthContext';
import { IconButton } from '../../components/IconButton';

export function AccountMenu() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  if (!user) return null;
  const name = `${user.first_name} ${user.last_name}`;
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <IconButton label={`Account menu for ${name}`} tone="dark">
          <span className="wdth-87 flex size-9 items-center justify-center rounded-full border-2 border-white text-sm font-bold">
            {user.first_name[0]}
            {user.last_name[0]}
          </span>
        </IconButton>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={8}
          collisionPadding={8}
          className="floating-overlay z-20 min-w-64 max-w-[calc(100vw-16px)] rounded-overlay bg-paper text-ink shadow-overlay"
        >
          <div className="grid gap-1 border-b border-rule p-4">
            <p className="t-strong">{name}</p>
            <p className="t-meta break-all text-graphite">{user.email}</p>
            <p className="t-meta text-graphite">{user.company.name}</p>
          </div>
          <DropdownMenu.Item asChild>
            <Link
              to="/account"
              className="flex h-11 items-center gap-2 px-4 data-highlighted:bg-hover"
            >
              <UserCircleIcon size={20} weight="bold" aria-hidden />
              Manage account
            </Link>
          </DropdownMenu.Item>
          <DropdownMenu.Separator className="h-px bg-rule" />
          <DropdownMenu.Item
            onSelect={() => {
              void signOut().then(() => navigate('/login?reason=signed_out', { replace: true }));
            }}
            className="flex h-11 cursor-pointer items-center gap-2 px-4 data-highlighted:bg-hover"
          >
            <SignOutIcon size={20} weight="bold" aria-hidden />
            Sign out
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
