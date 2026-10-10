import { QuestionIcon } from '@phosphor-icons/react';
import { Link, useLocation } from 'react-router-dom';
import { Mark } from '../../components/Mark';
import { IconButton } from '../../components/IconButton';
import { HelpSheet } from './HelpSheet';
import { AccountMenu } from './AccountMenu';
import { NotificationBell } from './NotificationBell';

export function TopBar() {
  const { pathname } = useLocation();
  const screen =
    pathname === '/'
      ? 'dashboard'
      : pathname === '/account'
        ? 'Manage account'
        : pathname === '/my-items'
          ? 'My items'
          : pathname === '/projects/new'
            ? 'New project'
            : pathname.includes('/items/')
              ? 'Punch item'
              : 'Project';
  return (
    <>
      <a
        href="#main"
        className="fixed top-2 left-2 z-50 flex min-h-11 -translate-y-24 items-center rounded-control bg-paper px-4 text-ink focus:translate-y-0"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-10 flex h-15 items-center justify-between bg-ink pr-4 pl-4 text-white sm:pl-6">
        <Link to="/" className="on-dark flex min-h-11 items-center gap-2">
          <Mark size={22} onDark />
          <span className="wdth-125 text-[1.375rem] font-extrabold tracking-[-0.01em]">
            PunchList
          </span>
        </Link>
        <nav aria-label="App controls" className="flex items-center gap-1">
          <HelpSheet
            screen={screen}
            trigger={
              <IconButton label="Help for this page" tone="dark">
                <span className="flex size-8 items-center justify-center rounded-full border border-white">
                  <QuestionIcon size={18} weight="bold" aria-hidden />
                </span>
              </IconButton>
            }
          />
          <NotificationBell />
          <AccountMenu />
        </nav>
      </header>
    </>
  );
}
