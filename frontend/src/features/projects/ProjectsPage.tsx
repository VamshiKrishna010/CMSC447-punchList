import { Link, useSearchParams } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components/Button';
import { ErrorState } from '../../components/ErrorState';
import { useAuth } from '../auth/AuthContext';
import { useVisibleProjects } from '../dashboard/api';
import { ProjectTile } from '../dashboard/ProjectTile';
import { useMembers } from '../items/api';
import { projectPermissions } from '../../lib/permissions';
import type { ProjectSummary } from '../../lib/types';
import { useProjectWork } from '../drawings/viewerApi';
import { isOverdue } from '../../lib/dates';

const PROJECT_STATUS_LABEL = {
  planned: 'Planned',
  active: 'Active',
  on_hold: 'On Hold',
  completed: 'Completed',
} as const;
export function ProjectStatusBadge({
  archived,
  status = 'active',
}: {
  archived: boolean;
  status?: ProjectSummary['status'];
}) {
  return (
    <span className={`project-status ${archived ? 'is-archived' : ''}`}>
      {archived ? 'Archived' : PROJECT_STATUS_LABEL[status]}
    </span>
  );
}
// SCRUM-121: Admins see how many items wait for their review; selecting it lists exactly those.
// Power Collaborators and Collaborators can't approve, so they don't see the count.
export function PendingReviewLink({ project, count }: { project: ProjectSummary; count: number }) {
  if (!projectPermissions(project).canCloseItems) return null;
  return (
    <Link
      className="pending-review-link"
      to={`/projects/${project.id}/items?status=ready_for_review`}
      aria-label={`${count} Pending Review. Show these items.`}
    >
      <span className="t-count">{count}</span> Pending Review
    </Link>
  );
}
export function ProjectCard({ project }: { project: ProjectSummary }) {
  const permissions = projectPermissions(project);
  const members = useMembers(project.id, permissions.canViewMembers);
  const work = useProjectWork(project);
  const counts = work.isSuccess
    ? {
        open: work.data.filter((item) => item.status === 'open').length,
        in_progress: work.data.filter((item) => item.status === 'in_progress').length,
        ready_for_review: work.data.filter((item) => item.status === 'ready_for_review').length,
        closed: work.data.filter((item) => item.status === 'closed').length,
        overdue: work.data.filter((item) => isOverdue(item.due_date, item.status)).length,
        total: work.data.length,
      }
    : undefined;
  return (
    <article className="project-card">
      {counts ? (
        <ProjectTile project={{ ...project, counts }} showThumbnail={false} />
      ) : (
        <div className="project-panel">
          <Button to={`/projects/${project.id}`}>{project.name}</Button>
          {work.isError ? (
            <ErrorState message="Punch item counts unavailable." refetch={work.refetch} />
          ) : (
            <p role="status">Loading project counts…</p>
          )}
        </div>
      )}
      <div className="project-card-meta">
        <ProjectStatusBadge archived={project.is_archived} status={project.status} />
        {counts && <PendingReviewLink project={project} count={counts.ready_for_review} />}
        <p>
          {!permissions.canViewMembers
            ? 'Member count restricted'
            : members.isError
              ? 'Member count unavailable'
              : members.isPending
                ? 'Loading members…'
                : `${members.data.length} members`}
        </p>
        <p>Updated {new Date(project.updated_at).toLocaleDateString()}</p>
      </div>
    </article>
  );
}
export function ProjectsPage() {
  const query = useVisibleProjects();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [filters, setFilters] = useState(() => ({
    q: params.get('q') ?? '',
    status: params.get('status') ?? 'active',
    sort: params.get('sort') ?? 'updated',
  }));
  const { q: search, status, sort } = filters;
  useEffect(() => {
    const next = new URLSearchParams(filters);
    if (next.toString() !== params.toString()) setParams(next, { replace: true });
  }, [filters, params, setParams]);
  function filter(key: string, value: string) {
    setFilters((current) => ({ ...current, [key]: value }));
  }
  const projects = (query.isSuccess ? query.data : [])
    .filter(
      (project) =>
        project.name.toLowerCase().includes(search.trim().toLowerCase()) &&
        (status === 'all' ||
          (status === 'archived'
            ? project.is_archived
            : status === 'open'
              ? !project.is_archived && project.counts.open > 0
              : !project.is_archived &&
                (status === 'active'
                  ? (project.status ?? 'active') === 'active'
                  : project.status === status))),
    )
    .sort((a, b) =>
      sort === 'name' ? a.name.localeCompare(b.name) : b.updated_at.localeCompare(a.updated_at),
    );
  return (
    <div className="project-page project-list-page">
      <PageHeader
        title="My Projects"
        actions={
          user?.can_create_projects && (
            <Button to="/projects/new" variant="primary">
              Create Project
            </Button>
          )
        }
      />
      <p className="mb-5 text-graphite">Your projects, drawings, and punch work in one place.</p>
      <div className="project-list-filters">
        <label>
          Search projects
          <input
            className="project-filter-input"
            value={search}
            onChange={(e) => filter('q', e.target.value)}
            placeholder="Search by project name"
          />
        </label>
        <label>
          Project status
          <select
            className="project-filter-input"
            value={status}
            onChange={(e) => filter('status', e.target.value)}
          >
            <option value="active">Active</option>
            <option value="planned">Planned</option>
            <option value="on_hold">On Hold</option>
            <option value="completed">Completed</option>
            <option value="archived">Archived</option>
            <option value="all">All projects</option>
            <option value="open">With open punch items</option>
          </select>
        </label>
        <label>
          Sort projects
          <select
            className="project-filter-input"
            value={sort}
            onChange={(e) => filter('sort', e.target.value)}
          >
            <option value="updated">Last updated</option>
            <option value="name">Name</option>
          </select>
        </label>
      </div>
      {status === 'open' && (
        <p className="t-meta mb-3 text-graphite">Showing projects with open punch items.</p>
      )}
      {query.isPending ? (
        <p role="status">Loading projects…</p>
      ) : query.isError ? (
        <ErrorState message="Couldn't load your projects." refetch={query.refetch} />
      ) : !projects.length ? (
        <section className="project-panel">
          <h2 className="t-h2">
            {query.data.length ? 'No projects match your filters' : 'No projects yet'}
          </h2>
          <p className="mt-3 text-graphite">
            {query.data.length
              ? 'Try another name or status.'
              : 'Create a project or ask your Admin to add you to one.'}
          </p>
        </section>
      ) : (
        <div className="project-list-grid">
          {projects.map((project) => (
            <ProjectCard key={project.id} project={project} />
          ))}
        </div>
      )}
    </div>
  );
}
