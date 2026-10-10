import { useState } from 'react';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { ErrorState } from '../../components/ErrorState';
import { Skeleton } from '../../components/Skeleton';
import { useAuth } from '../auth/AuthContext';
import { useProjects } from './api';
import { ProjectTile } from './ProjectTile';

export function ProjectGrid() {
  const query = useProjects();
  const { user } = useAuth();
  const [archived, setArchived] = useState(false);
  const projects = [...(query.data ?? [])].sort(
    (a, b) =>
      Number(a.is_archived) - Number(b.is_archived) || b.updated_at.localeCompare(a.updated_at),
  );
  const archiveCount = projects.filter((project) => project.is_archived).length;
  const visible = projects.filter((project) => archived || !project.is_archived);
  return (
    <section aria-labelledby="projects-heading" className="min-w-0">
      <div className="mb-3 flex min-h-11 items-center justify-between gap-2">
        <h2 id="projects-heading" className="t-h2">
          Projects <span className="font-medium text-graphite">{visible.length}</span>
        </h2>
        {archiveCount > 0 && (
          <Button variant="quiet" aria-pressed={archived} onClick={() => setArchived(!archived)}>
            {archived ? 'Hide archived' : `Show archived (${archiveCount})`}
          </Button>
        )}
      </div>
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
