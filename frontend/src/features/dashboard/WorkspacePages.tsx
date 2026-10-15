import { useSearchParams, useParams } from 'react-router-dom';
import { useEffect } from 'react';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components/Button';
import { ErrorState } from '../../components/ErrorState';
import { useAuth } from '../auth/AuthContext';
import { NotificationList } from '../shell/NotificationList';
import { ProjectGrid } from './ProjectGrid';
import { AssignedRow } from './AssignedRow';
import { useAssigned, useProjects } from './api';
import { can } from '../../lib/permissions';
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

export function AssignmentsPage() {
  const query = useAssigned();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? 'all';
  const search = params.get('q') ?? '';
  const items = (query.data ?? []).filter(
    (item) =>
      (status === 'all' || item.status === status) &&
      `${item.title} ${item.project_name}`.toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <div className="mx-auto max-w-[1000px] px-4 py-6 sm:px-6">
      <PageHeader title="My Assignments" />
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
  const query = useProjects();
  const project = query.data?.find((item) => item.id === projectId);
  useEffect(() => {
    if (user && project) rememberProject(user.id, project.id);
  }, [user, project]);
  if (query.isPending)
    return (
      <p role="status" className="p-6">
        Loading project…
      </p>
    );
  if (query.isError)
    return <ErrorState message="Couldn't load the project." refetch={query.refetch} />;
  if (!project)
    return (
      <PlaceholderPage
        title="Project unavailable"
        description="This project is not available to your account."
      />
    );
  const restricted =
    (section === 'Reports' && !can(project.my_role, 'export.run')) ||
    (section === 'Project Settings' && !can(project.my_role, 'project.manage'));
  if (restricted)
    return (
      <PlaceholderPage
        title="Access restricted"
        description="Your project role does not allow access to this page."
      />
    );
  if (description)
    return <PlaceholderPage title={section} description={`${project.name}. ${description}`} />;
  return (
    <div className="mx-auto max-w-[1100px] px-4 py-6 sm:px-6">
      <PageHeader kicker={project.name} title="Project Overview" />
      <p className="mb-6 text-graphite">
        {project.location} · {project.is_archived ? 'Archived' : 'Active project'}
      </p>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {[
          ['Open', project.counts.open],
          ['In progress', project.counts.in_progress],
          ['Completed', project.counts.completed],
          ['Overdue', project.counts.overdue],
        ].map(([label, count]) => (
          <div key={label} className="summary-card">
            <p className="t-meta text-graphite">{label}</p>
            <p className="t-h1">{count}</p>
          </div>
        ))}
      </div>
      <div className="mt-6">
        <Button to={`/projects/${project.id}/items`}>View punch items</Button>
      </div>
    </div>
  );
}
