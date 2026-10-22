import { useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Button } from '../../components/Button';
import { FormAlert } from '../../components/FormAlert';
import type { PunchItem, ProjectSummary } from '../../lib/types';
import type { DrawingDetail } from './viewerApi';
import { useMovePin, useLinkPin } from './viewerApi';
import { ApiError } from '../../lib/apiClient';
import { PIN_STATUSES } from './viewerModel';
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
  const [search, setSearch] = useState('');
  const submitting = useRef(false);
  const save = useMovePin(project.id);
  const link = useLinkPin(project.id, drawing.id);
  const pending = save.isPending || link.isPending;
  const access = useProjectAccess(project.id);
  const selected = items.find((item) => item.id === itemId);
  const existing = drawing.pins.find(
    (pin) => pin.punch_item_id === itemId && pin.drawing_id === drawing.id,
  );
  const supported =
    !!selected &&
    selected.project_id === project.id &&
    (existing
      ? selected.drawing?.id === drawing.id && access.permissions.canRepositionPins
      : !selected.pin && !selected.drawing && access.permissions.canPlacePins) &&
    !drawing.is_archived;
  const eligible = items.filter((item) => item.project_id === project.id && !item.is_voided);
  const filtered = eligible.filter(
    (item) =>
      `${item.item_number} ${item.id} ${item.title}`.toLowerCase().includes(search.toLowerCase()) ||
      item.id === itemId,
  );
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
            {movingItem ? 'Move Pin' : 'Link Pin to Punch Item'}
          </Dialog.Title>
          <Dialog.Description id="pin-placement-description" className="t-meta mt-3 text-graphite">
            Select an existing punch item in {project.name}. No new punch item will be created.{' '}
            {drawing.name} · Page {page}.
          </Dialog.Description>
          <form
            className="mt-5 grid gap-4"
            onSubmit={async (event) => {
              event.preventDefault();
              if (!supported || !selected || !coordinatesValid || submitting.current) return;
              submitting.current = true;
              setMessage('');
              try {
                const pin = existing
                  ? await save.mutateAsync({ pinId: existing.id, point, page })
                  : await link.mutateAsync({
                      punch_item_id: selected.id,
                      page_number: page,
                      ...point,
                    });
                onSaved(pin.id);
              } catch (error) {
                setMessage(
                  error instanceof ApiError && error.code === 'pin_exists'
                    ? 'This item already has a pin. Remove its existing location before linking it here.'
                    : 'The pin could not be saved. Your temporary location is preserved. Check your access and connection, then try again.',
                );
              } finally {
                submitting.current = false;
              }
            }}
          >
            {!movingItem && (
              <label className="grid gap-2 text-sm">
                Search punch items
                <input
                  className="min-h-11 rounded-control border border-field bg-paper px-3"
                  value={search}
                  disabled={pending}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by ID, number, or title"
                />
              </label>
            )}
            <label className="grid gap-2 text-sm font-semibold">
              Punch item
              <select
                aria-label="Punch item"
                required
                className="min-h-11 rounded-control border border-field bg-paper px-3"
                value={itemId}
                disabled={pending || !!movingItem}
                onChange={(event) => {
                  setItemId(event.target.value);
                  setMessage('');
                }}
              >
                <option value="">Select a punch item</option>
                {filtered.map((item) => (
                  <option key={item.id} value={item.id}>
                    #{item.item_number} {item.title}
                    {item.drawing && item.drawing.id !== drawing.id
                      ? ' (pinned on another drawing)'
                      : ''}
                  </option>
                ))}
              </select>
            </label>
            {selected && (
              <dl className="grid gap-2 text-sm">
                <div>
                  <dt>Punch Item ID</dt>
                  <dd>{selected.id}</dd>
                </div>
                <div>
                  <dt>Title</dt>
                  <dd>{selected.title}</dd>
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
                    disabled={pending}
                    value={coordinates[axis]}
                    onChange={(event) => coordinate(axis, event.target.value)}
                  />
                </label>
              ))}
            </div>
            {!eligible.some((item) => !item.pin && !item.drawing) && !drawing.pins.length && (
              <p className="t-meta text-graphite">
                No eligible punch items. Create an item first, or remove an existing pin before
                linking a new location.
                <Button to={`/projects/${project.id}/items`}>Open Punch Items</Button>
              </p>
            )}
            {selected && !supported && (
              <FormAlert tone="info">
                This item already has a pin on another drawing, or your role does not permit moving
                it. Remove its existing pin before linking another location.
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
              <Button disabled={pending} onClick={onCancel}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={!supported || !coordinatesValid}
                loading={pending}
                loadingLabel="Saving pin…"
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
