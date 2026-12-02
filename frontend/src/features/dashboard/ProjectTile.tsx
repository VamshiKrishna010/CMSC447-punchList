import { Link } from 'react-router-dom';
import type { ProjectSummary } from '../../lib/types';
import { ROLE_LABEL } from '../../lib/types';
import { RoleChip } from '../../components/RoleChip';
import { CloseoutBar } from './CloseoutBar';
import { ProjectThumbnail } from './ProjectThumbnail';
import { projectPermissions } from '../../lib/permissions';

export function ProjectTile({
  project,
  showThumbnail = true,
}: {
  project: ProjectSummary;
  showThumbnail?: boolean;
}) {
  const { counts } = project;
  return (
    <Link
      to={`/projects/${project.id}`}
      className="flex h-full min-w-0 flex-col overflow-hidden rounded-tile border border-rule bg-paper hover:border-ink"
      aria-label={`${project.name}, ${project.location ?? 'No location'}. Your role: ${ROLE_LABEL[project.my_role]}. ${counts.open} open, ${counts.in_progress} in progress, ${counts.overdue} overdue. ${counts.closed} of ${counts.total} closed.`}
    >
      {showThumbnail &&
        (projectPermissions(project).canViewDrawings ? (
          <ProjectThumbnail url={project.thumbnail_url} archived={project.is_archived} />
        ) : (
          <div className="flex h-40 items-center justify-center border-b border-rule bg-canvas">
            <span className="t-meta text-graphite">Project workspace</span>
          </div>
        ))}
      <div className="p-4">
        <h3 className="t-title line-clamp-2">{project.name}</h3>
        {project.description && (
          <p className="t-meta mt-2 line-clamp-2 text-graphite">{project.description}</p>
        )}
        <p className="t-meta mt-2 text-graphite">
          {project.is_archived
            ? 'Archived'
            : (
                {
                  planned: 'Planned project',
                  active: 'Active project',
                  on_hold: 'On Hold project',
                  completed: 'Completed project',
                } as const
              )[project.status ?? 'active']}
        </p>
        <div className="mt-2 flex min-w-0 flex-wrap items-center gap-2">
          <span className="t-meta min-w-0 flex-1 truncate text-graphite">{project.location}</span>
          <RoleChip role={project.my_role} />
        </div>
      </div>
      <div className="mt-auto grid grid-cols-3 border-t border-rule">
        {[
          { label: 'Open', value: counts.open },
          { label: 'In progress', value: counts.in_progress },
          { label: 'Overdue', value: counts.overdue },
        ].map(({ label, value }) => (
          <div key={label} className="border-l border-rule px-3 pt-2.5 pb-3 first:border-l-0">
            <p className="t-label text-graphite">{label}</p>
            <p className="t-count mt-1 flex items-center gap-1.5">
              {label === 'Overdue' && value > 0 && (
                <span aria-hidden className="hazard-fine size-3 border border-ink" />
              )}
              {value}
            </p>
          </div>
        ))}
      </div>
      <CloseoutBar counts={counts} />
    </Link>
  );
}
