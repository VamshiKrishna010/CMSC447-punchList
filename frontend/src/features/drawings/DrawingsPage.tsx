import { PageHeader } from '../../components/PageHeader';
import { ErrorState } from '../../components/ErrorState';
import type { ProjectSummary } from '../../lib/types';
import { projectPermissions } from '../../lib/permissions';
import { useDrawings } from './api';
import { UploadDrawingModal } from './UploadDrawingModal';

// SRS 4.4.3 / Use Case 1: the project's Drawings list, with a thumbnail, name, and item
// count per drawing. Only Admins see the upload action (SRS 4.4.1, backend Perm.drawing_manage).
export function DrawingsPage({ project }: { project: ProjectSummary }) {
  const drawings = useDrawings(project.id);
  const canUpload = projectPermissions(project).canManageDrawings && !project.is_archived;
  return (
    <div className="mx-auto max-w-[1000px] px-4 py-6 sm:px-6">
      <PageHeader
        kicker={project.name}
        title="Drawings"
        actions={canUpload && <UploadDrawingModal projectId={project.id} />}
      />
      <section aria-label="Drawings" className="rounded-tile border border-rule bg-paper">
        {drawings.isPending ? (
          <p role="status" className="p-5">
            Loading drawings…
          </p>
        ) : drawings.isError ? (
          <ErrorState message="Couldn't load drawings." refetch={drawings.refetch} />
        ) : !drawings.data?.length ? (
          <p className="t-meta p-5 text-graphite">No drawings yet.</p>
        ) : (
          <ul>
            {drawings.data.map((drawing) => (
              <li
                key={drawing.id}
                className="flex items-center gap-4 border-b border-rule px-5 py-3.5 last:border-0"
              >
                <div className="h-16 w-16 shrink-0 overflow-hidden rounded-control border border-rule bg-hover">
                  {drawing.thumbnail_url ? (
                    <img
                      src={drawing.thumbnail_url}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="drawing-hatch h-full w-full" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="t-strong">{drawing.name}</p>
                  <p className="t-meta text-graphite">
                    {drawing.item_count} {drawing.item_count === 1 ? 'item' : 'items'}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
