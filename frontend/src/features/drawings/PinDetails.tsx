import { XIcon } from '@phosphor-icons/react';
import { Button } from '../../components/Button';
import { IconButton } from '../../components/IconButton';
import { ErrorState } from '../../components/ErrorState';
import { PRIORITY_LABEL } from '../../lib/types';
import type { ProjectSummary } from '../../lib/types';
import { usePinItemDetail, useRemovePin } from './viewerApi';
import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { FormAlert } from '../../components/FormAlert';
import { PIN_STATUSES } from './viewerModel';

export function PinDetails({
  project,
  drawingId,
  itemId,
  onClose,
  onMove,
  canMove,
  canRemove,
  pinId,
  onRemoved,
}: {
  project: ProjectSummary;
  drawingId: string;
  itemId: string;
  onClose: () => void;
  onMove: () => void;
  canMove: boolean;
  canRemove: boolean;
  pinId: string;
  onRemoved: () => void;
}) {
  const [confirmRemove, setConfirmRemove] = useState(false);
  const remove = useRemovePin(project.id);
  const query = usePinItemDetail(project, itemId);
  const item = query.isSuccess && query.data.drawing?.id === drawingId ? query.data : undefined;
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
          {canMove && <Button onClick={onMove}>Move Pin</Button>}
          {canRemove && (
            <div>
              <Button onClick={() => setConfirmRemove(true)}>Remove Pin</Button>
              <Dialog.Root
                open={confirmRemove}
                onOpenChange={(value) => {
                  if (!remove.isPending) setConfirmRemove(value);
                }}
              >
                <Dialog.Portal>
                  <Dialog.Overlay className="fixed inset-0 z-30 bg-ink/40" />
                  <Dialog.Content className="pin-placement-dialog">
                    <Dialog.Title className="t-h2">Remove Pin?</Dialog.Title>
                    <Dialog.Description className="my-4 text-sm">
                      Only this drawing location will be removed. The punch item, photos, comments,
                      and history will remain.
                    </Dialog.Description>
                    {remove.isError && (
                      <FormAlert>
                        Could not remove the pin. Nothing has been removed. Try again.
                      </FormAlert>
                    )}
                    <div className="mt-5 flex gap-3">
                      <Button disabled={remove.isPending} onClick={() => setConfirmRemove(false)}>
                        Cancel
                      </Button>
                      <Button
                        variant="primary"
                        loading={remove.isPending}
                        onClick={async () => {
                          if (remove.isPending) return;
                          try {
                            await remove.mutateAsync(pinId);
                            setConfirmRemove(false);
                            onRemoved();
                          } catch {
                            /* The dialog shows the mutation error and preserves the pin. */
                          }
                        }}
                      >
                        Remove Pin
                      </Button>
                    </div>
                  </Dialog.Content>
                </Dialog.Portal>
              </Dialog.Root>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
