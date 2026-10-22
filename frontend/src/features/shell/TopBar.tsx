import { ArrowLeftIcon, QuestionIcon } from '@phosphor-icons/react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Mark } from '../../components/Mark';
import { IconButton } from '../../components/IconButton';
import { HelpSheet } from './HelpSheet';
import { AccountMenu } from './AccountMenu';
import { NotificationBell } from './NotificationBell';
import { MobileNavigation } from './MobileNavigation';

export function TopBar() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const screen =
    pathname === '/'
      ? 'dashboard'
      : pathname === '/projects'
        ? 'My Projects'
        : pathname === '/notifications'
          ? 'Notifications'
          : pathname === '/account'
            ? 'Settings'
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
      <header className="workspace-topbar sticky top-0 z-10 flex h-15 items-center justify-between border-b border-rule bg-paper px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-2">
          {pathname !== '/' && (
            <IconButton label="Go back" onClick={() => navigate(-1)}>
              <ArrowLeftIcon size={24} aria-hidden />
            </IconButton>
          )}
          <MobileNavigation />
          <Link
            to="/"
            aria-label="PunchList home"
            className="flex min-h-11 items-center gap-2"
          >
            <Mark size={22} />
            <span className="wdth-125 text-lg font-extrabold tracking-[-0.01em] max-[460px]:hidden">
              PunchList
            </span>
          </Link>
          <span className="t-meta ml-2 hidden border-l border-rule pl-4 text-graphite md:block">
            {screen === 'dashboard' ? 'Workspace / Dashboard' : `Workspace / ${screen}`}
          </span>
        </div>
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
