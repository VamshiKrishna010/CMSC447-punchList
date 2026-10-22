import { useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Button } from '../../components/Button';
import { FormAlert } from '../../components/FormAlert';
import type { PunchItem, ProjectSummary } from '../../lib/types';
import type { DrawingDetail } from './viewerApi';
import { useMovePin } from './viewerApi';
import type { Point } from './viewerModel';
import { useProjectAccess } from '../projects/useProjectAccess';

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
  movingItem?: string;
  onPoint: (point: Point) => void;
  onCancel: () => void;
  onSaved: (pinId: string) => void;
}) {
  const [itemId, setItemId] = useState(movingItem ?? '');
  const [point, setPoint] = useState(initialPoint);
  const [coordinates, setCoordinates] = useState({
    x: (initialPoint.x * 100).toFixed(2),
    y: (initialPoint.y * 100).toFixed(2),
  });
  const [message, setMessage] = useState('');
  const submitting = useRef(false);
  const save = useMovePin(project.id);
  const access = useProjectAccess(project.id);
  const selected = items.find((item) => item.id === itemId);
  const existing = drawing.pins.find(
    (pin) => pin.punch_item_id === itemId && pin.drawing_id === drawing.id,
  );
  const supported =
    !!selected &&
    selected.drawing.id === drawing.id &&
    !!existing &&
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
          <Dialog.Title className="t-h2">
            {movingItem ? 'Reposition Pin' : 'Place Pin'}
          </Dialog.Title>
          <Dialog.Description id="pin-placement-description" className="t-meta mt-3 text-graphite">
            Select an existing punch item in {project.name}. No new punch item will be created.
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
                  'The pin could not be saved. Check your access and connection, then try again.',
                );
              } finally {
                submitting.current = false;
              }
            }}
          >
            <label className="grid gap-2 text-sm font-semibold">
              Punch item
              <select
                aria-label="Punch item"
                required
                className="min-h-11 rounded-control border border-field bg-paper px-3"
                value={itemId}
                disabled={save.isPending || !!movingItem}
                onChange={(event) => {
                  setItemId(event.target.value);
                  setMessage('');
                }}
              >
                <option value="">Select a punch item</option>
                {items.map((item) => (
                  <option key={item.id} value={item.id}>
                    #{item.item_number} {item.title}
                    {item.drawing.id !== drawing.id ? ' (another drawing)' : ''}
                  </option>
                ))}
              </select>
            </label>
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
            {!items.length && (
              <p className="t-meta text-graphite">
                Create a punch item first. There are no existing punch items available in this
                project.
              </p>
            )}
            {selected && !supported && (
              <FormAlert tone="info">
                This item cannot be linked to this drawing yet. The API only moves an existing pin
                on its current drawing; attaching or transferring a pin needs backend support.
              </FormAlert>
            )}
            {supported && (
              <p className="t-meta text-graphite">
                This item already has a pin on this drawing. Confirming moves that pin to the
                selected location.
              </p>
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
                loadingLabel="Saving pin…"
              >
                Confirm Position
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
