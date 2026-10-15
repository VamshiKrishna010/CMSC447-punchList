import type { ElementType } from 'react';
import { NavLink, Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeftIcon,
  BellIcon,
  BuildingsIcon,
  ChartBarIcon,
  ClipboardTextIcon,
  GearIcon,
  HouseIcon,
  MapTrifoldIcon,
  SignOutIcon,
  UsersIcon,
} from '@phosphor-icons/react';
import { Mark } from '../../components/Mark';
import { useAuth } from '../auth/AuthContext';
import { useProjects } from '../dashboard/api';
import { can } from '../../lib/permissions';
import { ROLE_LABEL } from '../../lib/types';

export function NavigationItem({
  to,
  label,
  icon: Icon,
  end = false,
  onNavigate,
}: {
  to: string;
  label: string;
  icon: ElementType;
  end?: boolean;
  onNavigate?: () => void;
}) {
  return (
    <NavLink
      to={to}
      end={end}
      onClick={onNavigate}
      title={label}
      className={({ isActive }) => `sidebar-link ${isActive ? 'is-active' : ''}`}
    >
      <Icon size={21} aria-hidden />
      <span className="sidebar-label">{label}</span>
    </NavLink>
  );
}

export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { pathname } = useLocation();
  const projectId = /^\/projects\/([^/]+)/.exec(pathname)?.[1];
  const projects = useProjects();
  const project = projects.data?.find((item) => item.id === projectId);
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const inProject = !!projectId && projectId !== 'new';
  const base = `/projects/${projectId}`;
  const homeLinks = [
    { to: '/', label: 'Dashboard', icon: HouseIcon, end: true },
    { to: '/projects', label: 'My Projects', icon: BuildingsIcon },
    { to: '/my-items', label: 'My Assignments', icon: ClipboardTextIcon },
    { to: '/notifications', label: 'Notifications', icon: BellIcon },
    { to: '/account', label: 'Settings', icon: GearIcon },
  ];
  const projectLinks = [
    { to: base, label: 'Project Overview', icon: HouseIcon, end: true },
    { to: `${base}/items`, label: 'Punch Items', icon: ClipboardTextIcon },
    { to: `${base}/drawings`, label: 'Drawings & Pins', icon: MapTrifoldIcon },
    { to: `${base}/members`, label: 'Project Members', icon: UsersIcon },
    ...(project && can(project.my_role, 'export.run')
      ? [{ to: `${base}/reports`, label: 'Reports', icon: ChartBarIcon }]
      : []),
    ...(project && can(project.my_role, 'project.manage')
      ? [{ to: `${base}/settings`, label: 'Project Settings', icon: GearIcon }]
      : []),
  ];
  return (
    <div className="sidebar-content">
      <Link to="/" onClick={onNavigate} className="sidebar-brand" aria-label="PunchList home">
        <Mark size={25} />
        <span className="sidebar-label wdth-125 font-extrabold">PunchList</span>
      </Link>
      {inProject && (
        <div className="sidebar-project">
          <Link
            to="/"
            onClick={onNavigate}
            className="flex min-h-11 items-center gap-2 text-graphite"
            title="Back to Home"
          >
            <ArrowLeftIcon size={20} aria-hidden />
            <span className="sidebar-label">Back to Home</span>
          </Link>
          <p className="sidebar-label t-strong mt-2">{project?.name ?? 'Project'}</p>
        </div>
      )}
      <nav
        aria-label={inProject ? 'Project navigation' : 'Home navigation'}
        className="grid gap-1 px-3 py-5"
      >
        {(inProject ? projectLinks : homeLinks).map((item) => (
          <NavigationItem key={item.to} {...item} onNavigate={onNavigate} />
        ))}
      </nav>
      {user && (
        <div className="sidebar-profile">
          <Link
            to="/account"
            onClick={onNavigate}
            className="flex min-h-11 min-w-0 items-center gap-3"
            title="Profile settings"
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-canvas font-bold">
              {user.first_name[0]}
              {user.last_name[0]}
            </span>
            <span className="sidebar-label min-w-0">
              <span className="t-meta block truncate font-semibold">
                {user.first_name} {user.last_name}
              </span>
              <span className="t-label block text-graphite">
                {project
                  ? ROLE_LABEL[project.my_role]
                  : user.can_create_projects
                    ? 'Project Admin'
                    : 'Project member'}
              </span>
            </span>
          </Link>
          <button
            type="button"
            title="Sign out"
            className="sidebar-link mt-2 w-full"
            onClick={() => {
              void signOut().then(() => navigate('/login?reason=signed_out', { replace: true }));
            }}
          >
            <SignOutIcon size={21} aria-hidden />
            <span className="sidebar-label">Sign out</span>
          </button>
        </div>
      )}
    </div>
  );
}
