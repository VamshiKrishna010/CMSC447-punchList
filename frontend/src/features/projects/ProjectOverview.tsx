import { useLocation } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components/Button';
import { ErrorState } from '../../components/ErrorState';
import { projectPermissions } from '../../lib/permissions';
import type { ProjectSummary } from '../../lib/types';
import { useProjectDetail, useProjectActivity } from './api';
import { useProjectWork } from '../drawings/viewerApi';
import { useDrawings } from '../drawings/api';
import { useMembers } from '../items/api';
import { ProjectStatusBadge } from './ProjectsPage';
import { ProjectActions } from './ProjectActions';

export function ProjectOverview({ project }: { project: ProjectSummary }) {
  const detail = useProjectDetail(project.id);
  const work = useProjectWork(project);
  const access = projectPermissions(project);
  const activity = useProjectActivity(project.id);
  const location = useLocation();
  return (
    <div className="project-page">
      <PageHeader title="Project Overview" kicker={project.name} />
      {(location.state as { projectCreated?: boolean } | null)?.projectCreated && (
        <p role="status" className="project-panel mb-4">
          Project created successfully.
        </p>
      )}
      <ProjectStatusBadge archived={project.is_archived} />
      {detail.isPending ? (
        <p role="status">Loading project details…</p>
      ) : detail.isError ? (
        <ErrorState message="Couldn't load project details." refetch={detail.refetch} />
      ) : (
        <div className="my-4">
          <p>{detail.data.description || 'No description provided.'}</p>
          <p className="mt-2 text-graphite">{detail.data.location || 'No location provided'}</p>
        </div>
      )}
      <ProjectActions projectId={project.id} />
      {!access.canViewAllItems && (
        <p className="mb-4 text-graphite">
          These counts cover your assigned work. Project-wide item totals are restricted.
        </p>
      )}
      {work.isPending ? (
        <p role="status">Loading permitted punch items…</p>
      ) : work.isError ? (
        <ErrorState message="Couldn't load project punch items." refetch={work.refetch} />
      ) : (
        <>
          <div className="project-summary-grid">
            {[
              ['Total Punch Items', work.data.length],
              ['Open Items', work.data.filter((i) => i.status === 'open').length],
              ['In Progress', work.data.filter((i) => i.status === 'in_progress').length],
              ['Ready for Review', 'Unavailable'],
              ['Completed Items', work.data.filter((i) => i.status === 'completed').length],
            ].map(([label, value]) => (
              <div key={label} className="summary-card">
                <h2 className="t-meta text-graphite">{label}</h2>
                <p className="t-h2">{value}</p>
              </div>
            ))}
          </div>
          <p className="t-meta my-3 text-graphite">
            Ready for Review and verified Closed statuses are not available yet. Completed reflects
            the current workflow.
          </p>
          <section className="project-panel mt-6">
            <h2 className="t-h2">Recent Punch Items</h2>
            {!work.data.length ? (
              <p className="mt-3 text-graphite">No permitted punch items yet.</p>
            ) : (
              <ul className="project-overview-list">
                {[...work.data]
                  .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
                  .slice(0, 5)
                  .map((item) => (
                    <li key={item.id}>
                      <Button variant="quiet" to={`/projects/${project.id}/items/${item.id}`}>
                        #{item.item_number} {item.title}
                      </Button>
                      <span className="t-meta text-graphite">{item.status.replace('_', ' ')}</span>
                    </li>
                  ))}
              </ul>
            )}
            <Button to={`/projects/${project.id}/${access.canViewAllItems ? 'items' : 'my-items'}`}>
              {access.canViewAllItems ? 'View punch items' : 'View my assigned items'}
            </Button>
          </section>
        </>
      )}
      <div className="project-overview-columns">
        {access.canViewDrawings && <OverviewDrawings project={project} />}
        {access.canViewMembers && <OverviewMembers project={project} />}
      </div>
      {access.canManagePermissions && (
        <section className="project-panel mt-6">
          <h2 className="t-h2">Recent Activity</h2>
          {activity.isPending ? (
            <p role="status">Loading activity…</p>
          ) : activity.isError ? (
            <ErrorState message="Couldn't load project activity." refetch={activity.refetch} />
          ) : !activity.data?.length ? (
            <p className="mt-3 text-graphite">No activity yet.</p>
          ) : (
            <ul className="project-overview-list">
              {activity.data.map((entry) => (
                <li key={entry.id}>
                  <span>
                    {entry.actor?.name ?? 'System'} ·{' '}
                    {entry.action.replace(/([a-z])([A-Z])/g, '$1 $2')}
                  </span>
                  <time className="t-meta text-graphite" dateTime={entry.timestamp}>
                    {new Date(entry.timestamp).toLocaleString()}
                  </time>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
function OverviewDrawings({ project }: { project: ProjectSummary }) {
  const query = useDrawings(project.id);
  return (
    <section className="project-panel">
      <h2 className="t-h2">Project Drawings</h2>
      {query.isPending ? (
        <p role="status">Loading drawings…</p>
      ) : query.isError ? (
        <ErrorState message="Couldn't load drawings." refetch={query.refetch} />
      ) : !query.data?.length ? (
        <p className="my-3 text-graphite">
          No drawings yet. Upload the first floor plan in Drawings & Pins.
        </p>
      ) : (
        <ul className="project-overview-list">
          {query.data
            .filter((d) => d.project_id === project.id)
            .slice(0, 4)
            .map((d) => (
              <li key={d.id}>
                <Button variant="quiet" to={`/projects/${project.id}/drawings/${d.id}`}>
                  {d.name}
                </Button>
                <span className="t-meta">
                  {d.page_count} {d.page_count === 1 ? 'page' : 'pages'}
                </span>
              </li>
            ))}
        </ul>
      )}
      <Button to={`/projects/${project.id}/drawings`}>Open Drawings & Pins</Button>
    </section>
  );
}
function OverviewMembers({ project }: { project: ProjectSummary }) {
  const query = useMembers(project.id);
  return (
    <section className="project-panel">
      <h2 className="t-h2">Project Members</h2>
      {query.isPending ? (
        <p role="status">Loading members…</p>
      ) : query.isError ? (
        <ErrorState message="Couldn't load members." refetch={query.refetch} />
      ) : (
        <ul className="project-overview-list">
          {query.data?.slice(0, 4).map((m) => (
            <li key={m.id}>
              <span>
                {m.first_name} {m.last_name}
              </span>
              <span className="t-meta text-graphite">{m.role.replaceAll('_', ' ')}</span>
            </li>
          ))}
        </ul>
      )}
      <Button to={`/projects/${project.id}/members`}>
        {project.my_role === 'admin' && !project.is_archived
          ? 'Manage Project Members'
          : 'View Project Members'}
      </Button>
    </section>
  );
}
