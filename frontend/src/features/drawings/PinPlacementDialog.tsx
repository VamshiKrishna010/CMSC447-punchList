import { useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Button } from '../../components/Button';
import { FormAlert } from '../../components/FormAlert';
import type { PunchItem, ProjectSummary } from '../../lib/types';
import type { DrawingDetail } from './viewerApi';
import { useMovePin } from './viewerApi';
import { PIN_STATUSES } from './viewerModel';
import type { Point } from './viewerModel';
import { useProjectAccess } from '../projects/useProjectAccess';

// SRS 4.5.6: confirm a new location for an item's one pin (BR-01). Pins are never linked or removed.
export function PinPlacementDialog({
  project,
  drawing,
  items,
  initialPoint,
  page,
  movingItem,
  onPoint,
  onCancel,
  onSaved,
}: {
  project: ProjectSummary;
  drawing: DrawingDetail;
  items: PunchItem[];
  initialPoint: Point;
  page: number;
  movingItem: string;
  onPoint: (point: Point) => void;
  onCancel: () => void;
  onSaved: (pinId: string) => void;
}) {
  const [point, setPoint] = useState(initialPoint);
  const [coordinates, setCoordinates] = useState({
    x: (initialPoint.x * 100).toFixed(2),
    y: (initialPoint.y * 100).toFixed(2),
  });
  const [message, setMessage] = useState('');
  const submitting = useRef(false);
  const save = useMovePin(project.id);
  const access = useProjectAccess(project.id);
  const selected = items.find((item) => item.id === movingItem);
  const existing = drawing.pins.find(
    (pin) => pin.punch_item_id === movingItem && pin.drawing_id === drawing.id,
  );
  const supported =
    !!selected &&
    !!existing &&
    selected.project_id === project.id &&
    access.permissions.canRepositionPins &&
    !drawing.is_archived;
  const coordinatesValid = Object.values(coordinates).every(
    (value) =>
      value.trim() !== '' &&
      Number.isFinite(Number(value)) &&
      Number(value) >= 0 &&
      Number(value) <= 100,
  );
  function coordinate(axis: 'x' | 'y', raw: string) {
    setCoordinates((current) => ({ ...current, [axis]: raw }));
    const value = Number(raw);
    if (!raw.trim()) return;
    if (!Number.isFinite(value) || value < 0 || value > 100) return;
    const next = { ...point, [axis]: value / 100 };
    setPoint(next);
    onPoint(next);
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !submitting.current) onCancel();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-30 bg-ink/40" />
        <Dialog.Content
          aria-describedby="pin-placement-description"
          className="pin-placement-dialog"
        >
          <Dialog.Title className="t-h2">Move Pin</Dialog.Title>
          <Dialog.Description id="pin-placement-description" className="t-meta mt-3 text-graphite">
            Confirm the new location for this item's pin. {drawing.name} · Page {page}.
          </Dialog.Description>
          <form
            className="mt-5 grid gap-4"
            onSubmit={async (event) => {
              event.preventDefault();
              if (!supported || !existing || !coordinatesValid || submitting.current) return;
              submitting.current = true;
              setMessage('');
              try {
                const pin = await save.mutateAsync({ pinId: existing.id, point, page });
                onSaved(pin.id);
              } catch {
                setMessage(
                  'The pin could not be moved. Your new location is preserved. Check your access and connection, then try again.',
                );
              } finally {
                submitting.current = false;
              }
            }}
          >
            {selected && (
              <dl className="grid gap-2 text-sm">
                <div>
                  <dt>Punch item</dt>
                  <dd>
                    #{selected.item_number} {selected.title}
                  </dd>
                </div>
                <div>
                  <dt>Status</dt>
                  <dd>{PIN_STATUSES[selected.status].label}</dd>
                </div>
                <div>
                  <dt>Assigned user</dt>
                  <dd>{selected.assignee?.name ?? 'Unassigned'}</dd>
                </div>
              </dl>
            )}
            <p className="t-meta text-graphite">
              Page {page}. Position measured from the top-left of the drawing.
            </p>
            <div className="grid grid-cols-2 gap-4">
              {(['x', 'y'] as const).map((axis) => (
                <label key={axis} className="grid gap-2 text-sm">
                  {axis === 'x' ? 'Across (%)' : 'Down (%)'}
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    required
                    className="min-h-11 w-full rounded-control border border-field bg-paper px-3"
                    disabled={save.isPending}
                    value={coordinates[axis]}
                    onChange={(event) => coordinate(axis, event.target.value)}
                  />
                </label>
              ))}
            </div>
            {!supported && (
              <FormAlert tone="info">
                This pin can't be moved here. The item may have changed, or your role does not
                permit moving pins.
              </FormAlert>
            )}
            {message && <FormAlert>{message}</FormAlert>}
            <div className="flex flex-wrap justify-end gap-3">
              <Button disabled={save.isPending} onClick={onCancel}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={!supported || !coordinatesValid}
                loading={save.isPending}
                loadingLabel="Moving pin…"
              >
                Save Pin
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
