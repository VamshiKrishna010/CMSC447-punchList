import { useSearchParams, useParams } from 'react-router-dom';
import { useEffect } from 'react';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components/Button';
import { ErrorState } from '../../components/ErrorState';
import { useAuth } from '../auth/AuthContext';
import { NotificationList } from '../shell/NotificationList';
import { ProjectGrid } from './ProjectGrid';
import { AssignedRow } from './AssignedRow';
import { useAssigned, useVisibleProjects } from './api';
import type { ProjectPermission as Permission } from '../../lib/permissions';
import { useProjectAccess } from '../projects/useProjectAccess';
import { ProjectActions } from '../projects/ProjectActions';
import { ProjectItemsPage } from '../items/ProjectItemsPage';
import { ItemDetail } from '../items/ItemDetail';
import { useItem } from '../items/api';
import { MembersPage } from '../members/MembersPage';
import { ReportsPage } from '../reports/ReportsPage';
import { DrawingsPage } from '../drawings/DrawingsPage';
import { PlaceholderPage } from '../placeholders/PlaceholderPage';
import { rememberProject } from './recentProjects';

export function ProjectsPage() {
  const { user } = useAuth();
  return (
    <div className="mx-auto max-w-[1360px] px-4 py-6 sm:px-6">
      <PageHeader
        title="My Projects"
        actions={
          user?.can_create_projects && (
            <Button to="/projects/new" variant="primary">
              New project
            </Button>
          )
        }
      />
      <ProjectGrid />
    </div>
  );
}

export function AssignmentsPage({ projectId }: { projectId?: string }) {
  const query = useAssigned();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? 'all';
  const search = params.get('q') ?? '';
  const items = (query.data ?? []).filter(
    (item) =>
      (!projectId || item.project_id === projectId) &&
      (status === 'all' || item.status === status) &&
      `${item.title} ${item.project_name}`.toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <div className="mx-auto max-w-[1000px] px-4 py-6 sm:px-6">
      <PageHeader title={projectId ? 'My Assigned Items' : 'My Assignments'} />
      <div className="mb-4 flex flex-wrap gap-3">
        <label className="grid gap-1 text-sm">
          Search assignments
          <input
            className="min-h-11 rounded-control border border-field bg-paper px-3"
            value={search}
            onChange={(event) => {
              const next = new URLSearchParams(params);
              next.set('q', event.target.value);
              setParams(next, { replace: true });
            }}
          />
        </label>
        <label className="grid gap-1 text-sm">
          Status
          <select
            className="min-h-11 rounded-control border border-field bg-paper px-3"
            value={status}
            onChange={(event) => {
              const next = new URLSearchParams(params);
              next.set('status', event.target.value);
              setParams(next);
            }}
          >
            <option value="all">All active assignments</option>
            <option value="open">Open</option>
            <option value="in_progress">In progress</option>
            <option value="pending_review">Pending review</option>
          </select>
        </label>
      </div>
      <section aria-label="Assigned items" className="rounded-tile border border-rule bg-paper">
        {status === 'pending_review' ? (
          <p className="p-5 text-graphite">Pending review tracking is not available yet.</p>
        ) : query.isPending ? (
          <p role="status" className="p-5">
            Loading assignments…
          </p>
        ) : query.isError ? (
          <ErrorState message="Couldn't load your assignments." refetch={query.refetch} />
        ) : !items.length ? (
          <p className="p-5 text-graphite">No assignments match your filters.</p>
        ) : (
          <ul>
            {items.map((item) => (
              <li key={item.id} className="border-b border-rule last:border-0">
                <AssignedRow item={item} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export function NotificationsPage() {
  return (
    <div className="mx-auto max-w-[1000px] px-4 py-6 sm:px-6">
      <PageHeader title="Notifications" />
      <div className="rounded-tile border border-rule bg-paper">
        <NotificationList onNavigate={() => {}} />
      </div>
    </div>
  );
}

export function ProjectPage({
  section = 'Project Overview',
  description,
}: {
  section?: string;
  description?: string;
}) {
  const { projectId } = useParams();
  const { user } = useAuth();
  const access = useProjectAccess(projectId);
  const visibleProjects = useVisibleProjects();
  const project = access.project;
  useEffect(() => {
    if (user && project) rememberProject(user.id, project.id);
  }, [user, project]);
  if (access.isPending)
    return (
      <p role="status" className="p-6">
        Loading project…
      </p>
    );
  if (access.isError)
    return <ErrorState message="Couldn't load the project." refetch={access.refetch} />;
  if (!project)
    return (
      <PlaceholderPage
        title="Project unavailable"
        description="This project is not available to your account."
      />
    );
  const requirements: Record<string, Permission> = {
    'Punch Items': 'canViewAllItems',
    'Drawings & Pins': 'canViewDrawings',
    'Project Members': 'canViewMembers',
    Reports: 'canReadReports',
    'Project Settings': 'canManagePermissions',
  };
  const requirement = requirements[section];
  const restricted = requirement && !access.permissions[requirement];
  if (restricted)
    return (
      <PlaceholderPage
        title="Access restricted"
        description="Your project role does not allow access to this page."
      />
    );
  if (section === 'My Assigned Items') return <AssignmentsPage projectId={project.id} />;
  if (section === 'Punch Items') return <ProjectItemsPage project={project} />;
  if (section === 'Project Members') return <MembersPage project={project} />;
  if (section === 'Reports') return <ReportsPage project={project} />;
  if (section === 'Drawings & Pins') return <DrawingsPage project={project} />;
  if (description)
    return <PlaceholderPage title={section} description={`${project.name}. ${description}`} />;
  if (visibleProjects.isPending)
    return (
      <p role="status" className="p-6">
        Loading project summary…
      </p>
    );
  if (visibleProjects.isError)
    return (
      <ErrorState message="Couldn't load the project summary." refetch={visibleProjects.refetch} />
    );
  const counts = visibleProjects.data.find((item) => item.id === project.id)?.counts;
  if (!counts)
    return (
      <PlaceholderPage
        title="Project unavailable"
        description="This project is not available to your account."
      />
    );
  return (
    <div className="mx-auto max-w-[1100px] px-4 py-6 sm:px-6">
      <PageHeader kicker={project.name} title="Project Overview" />
      <ProjectActions projectId={project.id} />
      {!access.permissions.canViewAllItems && (
        <p className="mb-4 text-graphite">
          These counts cover your assigned work. Project-wide item totals are restricted.
        </p>
      )}
      <p className="mb-6 text-graphite">
        {project.location} · {project.is_archived ? 'Archived' : 'Active project'}
      </p>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {[
          ['Open', counts.open],
          ['In progress', counts.in_progress],
          ['Completed', counts.completed],
          ['Overdue', counts.overdue],
        ].map(([label, count]) => (
          <div key={label} className="summary-card">
            <p className="t-meta text-graphite">{label}</p>
            <p className="t-h1">{count}</p>
          </div>
        ))}
      </div>
      <div className="mt-6">
        <Button
          to={`/projects/${project.id}/${access.permissions.canViewAllItems ? 'items' : 'my-items'}`}
        >
          {access.permissions.canViewAllItems ? 'View punch items' : 'View my assigned items'}
        </Button>
      </div>
    </div>
  );
}

export function ProjectItemPage() {
  const { projectId, itemId } = useParams();
  const { user } = useAuth();
  const access = useProjectAccess(projectId);
  // Collaborators may open only items assigned to them; the item read decides ownership,
  // so a collaborator's item stays visible after they mark it Completed.
  const item = useItem(itemId, !!access.project);
  const ownItem =
    !!item.data && item.data.project_id === projectId && item.data.assignee_id === user?.id;
  if (access.isPending || (access.project && item.isPending))
    return (
      <p role="status" className="p-6">
        Checking item access…
      </p>
    );
  if (access.isError)
    return <ErrorState message="Couldn't verify item access." refetch={access.refetch} />;
  if (!access.project || (!access.permissions.canViewAllItems && !ownItem))
    return (
      <PlaceholderPage
        title="Item unavailable"
        description="This item is not available to your account."
      />
    );
  return <ItemDetail project={access.project} itemId={itemId!} />;
}

export function NewProjectPage() {
  const { user } = useAuth();
  return user?.can_create_projects ? (
    <PlaceholderPage
      title="New project"
      description="Project setup will be added in a later sprint."
    />
  ) : (
    <PlaceholderPage title="Access restricted" description="Your account cannot create projects." />
  );
}
