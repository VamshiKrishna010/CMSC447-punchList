import { useState } from 'react';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { ErrorState } from '../../components/ErrorState';
import { Skeleton } from '../../components/Skeleton';
import { useAuth } from '../auth/AuthContext';
import { useVisibleProjects } from './api';
import { ProjectTile } from './ProjectTile';
import { Link, useSearchParams } from 'react-router-dom';
import { recentProjectIds } from './recentProjects';

export function ProjectGrid({ recent = false }: { recent?: boolean }) {
  const [params] = useSearchParams();
  const query = useVisibleProjects();
  const { user } = useAuth();
  const visits = recent && user ? recentProjectIds(user.id) : [];
  const [archived, setArchived] = useState(false);
  const projects = [...(query.isSuccess ? query.data : [])].sort(
    (a, b) =>
      Number(a.is_archived) - Number(b.is_archived) || b.updated_at.localeCompare(a.updated_at),
  );
  const archiveCount = projects.filter((project) => project.is_archived).length;
  const filtered = projects.filter(
    (project) =>
      (archived || !project.is_archived) &&
      (params.get('status') !== 'open' || project.counts.open > 0),
  );
  const visible = recent
    ? [...filtered]
        .sort((a, b) => {
          const rank = (id: string) => (visits.includes(id) ? visits.indexOf(id) : visits.length);
          return rank(a.id) - rank(b.id);
        })
        .slice(0, 3)
    : filtered;
  return (
    <section aria-labelledby="projects-heading" className="min-w-0">
      <div className="mb-3 flex min-h-11 items-center justify-between gap-2">
        <h2 id="projects-heading" className="t-h2">
          {recent ? 'Recent Projects' : 'Projects'}{' '}
          <span className="font-medium text-graphite">{visible.length}</span>
        </h2>
        {archiveCount > 0 && (
          <Button variant="quiet" aria-pressed={archived} onClick={() => setArchived(!archived)}>
            {archived ? 'Hide archived' : `Show archived (${archiveCount})`}
          </Button>
        )}
      </div>
      {recent && (
        <div className="t-meta mb-3 flex items-center justify-between gap-3 text-graphite">
          <span>
            {visits.length ? 'Your recent visits, then latest updates' : 'Most recently updated'}
          </span>
          <Link to="/projects" className="flex min-h-11 items-center font-semibold text-navigation">
            View all projects
          </Link>
        </div>
      )}
      {params.get('status') === 'open' && (
        <p className="t-meta mb-3 text-graphite">Showing projects with open punch items.</p>
      )}
      {query.isPending ? (
        <div
          role="status"
          aria-label="Loading projects"
          className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4"
        >
          {[0, 1, 2, 3].map((key) => (
            <Skeleton key={key} className="h-80" />
          ))}
        </div>
      ) : query.isError ? (
        <div className="rounded-tile border border-rule bg-paper">
          <ErrorState
            message="Couldn't load your projects. Check your connection and try again."
            refetch={query.refetch}
          />
        </div>
      ) : !visible.length ? (
        <div className="rounded-tile border border-rule bg-paper">
          <EmptyState
            title={user?.can_create_projects ? 'No projects yet' : "You're not on any projects yet"}
            description={
              user?.can_create_projects
                ? 'Create a project to start uploading drawings.'
                : 'When a project Admin adds you to a project, it shows up here.'
            }
            action={
              user?.can_create_projects && (
                <Button variant="primary" to="/projects/new">
                  New project
                </Button>
              )
            }
          />
        </div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4">
          {visible.map((project) => (
            <ProjectTile key={project.id} project={project} />
          ))}
        </div>
      )}
    </section>
  );
}
