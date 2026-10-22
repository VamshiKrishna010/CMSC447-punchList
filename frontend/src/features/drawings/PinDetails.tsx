import { XIcon } from '@phosphor-icons/react';
import { Button } from '../../components/Button';
import { IconButton } from '../../components/IconButton';
import { ErrorState } from '../../components/ErrorState';
import { PRIORITY_LABEL } from '../../lib/types';
import type { ProjectSummary } from '../../lib/types';
import { usePinItemDetail } from './viewerApi';
import { PIN_STATUSES } from './viewerModel';

export function PinDetails({
  project,
  drawingId,
  itemId,
  onClose,
  onMove,
  canMove,
  canRemove,
}: {
  project: ProjectSummary;
  drawingId: string;
  itemId: string;
  onClose: () => void;
  onMove: () => void;
  canMove: boolean;
  canRemove: boolean;
}) {
  const query = usePinItemDetail(project, itemId);
  const item = query.isSuccess && query.data.drawing.id === drawingId ? query.data : undefined;
  return (
    <aside aria-label="Selected punch item" className="drawing-details">
      <div className="mb-5 flex items-center justify-between gap-3">
        <h2 className="t-h2">Punch item details</h2>
        <IconButton label="Close pin details" onClick={onClose}>
          <XIcon size={22} aria-hidden />
        </IconButton>
      </div>
      {query.isPending ? (
        <p role="status">Loading item details…</p>
      ) : query.isError ? (
        <ErrorState message="Couldn't load this item." refetch={query.refetch} />
      ) : !item ? (
        <p>This item is no longer available on this drawing.</p>
      ) : (
        <div className="grid gap-5">
          <div>
            <p className="t-meta text-graphite">Punch Item #{item.item_number}</p>
            <h3 className="t-title mt-1">{item.title}</h3>
            <p className="t-meta mt-2 break-all text-graphite">ID: {item.id}</p>
          </div>
          <p className="text-sm whitespace-pre-wrap">
            {item.description || 'No description provided.'}
          </p>
          <dl className="grid grid-cols-2 gap-4 text-sm">
            {[
              ['Status', PIN_STATUSES[item.status].label],
              ['Priority', PRIORITY_LABEL[item.priority]],
              ['Assigned to', item.assignee?.name ?? 'Unassigned'],
              ['Due date', item.due_date ?? 'No due date'],
              ['Project', project.name],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-graphite">{label}</dt>
                <dd className="mt-1 font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
          {item.media.some((media) => media.media_type === 'image') && (
            <section aria-label="Item photos">
              <h3 className="t-strong mb-3">Photos</h3>
              <div className="grid grid-cols-2 gap-2">
                {item.media
                  .filter((media) => media.media_type === 'image')
                  .map((media) => (
                    <a key={media.id} href={media.url} target="_blank" rel="noreferrer">
                      <img
                        src={media.url}
                        alt={media.original_name || 'Punch item photo'}
                        className="h-28 w-full rounded-control object-cover"
                        loading="lazy"
                      />
                    </a>
                  ))}
              </div>
            </section>
          )}
          <Button to={`/projects/${project.id}/items/${item.id}`} variant="primary">
            View Full Punch Item
          </Button>
          {canMove && <Button onClick={onMove}>Reposition Pin</Button>}
          {canRemove && (
            <div>
              <Button disabled title="The backend cannot delete a pin while its punch item exists.">
                Remove Pin
              </Button>
              <p className="t-meta mt-2 text-graphite">
                Pin removal is not supported by the current API.
              </p>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
