import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Button } from '../../components/Button';
import { ErrorState } from '../../components/ErrorState';
import { PlaceholderPage } from '../placeholders/PlaceholderPage';
import { useProjectAccess } from '../projects/useProjectAccess';
import { projectPermissions } from '../../lib/permissions';
import type { ProjectSummary } from '../../lib/types';
import { useDrawing, useDrawingItems } from './viewerApi';
import type { DrawingDetail } from './viewerApi';
import { DrawingSurface } from './DrawingSurface';
import { DrawingToolbar } from './DrawingToolbar';
import { PinLegend, PinMarker } from './PinMarker';
import { PinDetails } from './PinDetails';
import { PinPlacementDialog } from './PinPlacementDialog';
import { CreateItemPanel } from './CreateItemPanel';
import { drawingPoint, fitScale, isDrag } from './viewerModel';
import type { Point, Size } from './viewerModel';
import './viewer.css';

export function DrawingViewerPage() {
  const { projectId, drawingId } = useParams();
  const access = useProjectAccess(projectId);
  if (access.isPending)
    return (
      <p role="status" className="p-6">
        Checking drawing access…
      </p>
    );
  if (access.isError)
    return <ErrorState message="Couldn't verify project access." refetch={access.refetch} />;
  if (!access.project || !access.permissions.canViewDrawings || !drawingId)
    return (
      <PlaceholderPage
        title="Drawing unavailable"
        description="This drawing is not available to your account."
      />
    );
  return (
    <DrawingViewer
      key={`${projectId}:${drawingId}`}
      project={access.project}
      drawingId={drawingId}
    />
  );
}

export function DrawingViewer({
  project,
  drawingId,
}: {
  project: ProjectSummary;
  drawingId: string;
}) {
  const drawing = useDrawing(project.id, drawingId);
  const items = useDrawingItems(project);
  if (drawing.isError || items.isError)
    return (
      <ErrorState
        message="Couldn't load the drawing and its permitted punch items."
        refetch={() => {
          void drawing.refetch();
          void items.refetch();
        }}
      />
    );
  if (drawing.isPending || items.isPending || !drawing.data || !items.data)
    return (
      <p role="status" className="p-6">
        Loading drawing and pins…
      </p>
    );
  return <DrawingWorkspace project={project} drawing={drawing.data} items={items.data} />;
}

type Items = NonNullable<ReturnType<typeof useDrawingItems>['data']>;
function DrawingWorkspace({
  project,
  drawing,
  items,
}: {
  project: ProjectSummary;
  drawing: DrawingDetail;
  items: Items;
}) {
  const permissions = projectPermissions(project);
  const [params] = useSearchParams();
  const targetHandled = useRef('');
  const viewport = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const gesture = useRef<{ pointerId: number; start: Point; pan: Point; moved: boolean } | null>(
    null,
  );
  const [viewSize, setViewSize] = useState<Size>({ width: 800, height: 600 });
  const [contentSize, setContentSize] = useState<Size>({ width: 1000, height: 700 });
  const [pan, setPan] = useState<Point>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [page, setPage] = useState(() =>
    Math.min(drawing.page_count, Math.max(1, Number(params.get('page')) || 1)),
  );
  const [pageCount, setPageCount] = useState(drawing.page_count);
  const [ready, setReady] = useState(false);
  const [fileError, setFileError] = useState(false);
  // Signed URLs change on polling. Keep the already loaded document stable.
  const [sourceUrl, setSourceUrl] = useState(drawing.file_url);
  const [attempt, setAttempt] = useState(0);
  const [placing, setPlacing] = useState(false);
  // 'create' places a pin for a new item (SRS 4.5.1); 'link' places or moves a pin for an existing one.
  const [mode, setMode] = useState<'create' | 'link'>('link');
  const [movingItem, setMovingItem] = useState<string>();
  const [draft, setDraft] = useState<{ point: Point; page: number } | null>(null);
  const [selectedId, setSelectedId] = useState<string>();
  const [focusPin, setFocusPin] = useState<string>();
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');
  const [assignee, setAssignee] = useState('');
  const [showClosed, setShowClosed] = useState(false);
  const [notice, setNotice] = useState('');
  const scale = fitScale(viewSize, contentSize) * zoom;
  const canPlace = permissions.canPlacePins && !drawing.is_archived;
  const canMove = permissions.canRepositionPins && !drawing.is_archived;
  const onSize = useCallback(
    (size: Size) =>
      setContentSize((current) =>
        current.width === size.width && current.height === size.height ? current : size,
      ),
    [],
  );
  const onReady = useCallback((value: boolean) => setReady(value), []);
  const onError = useCallback(() => {
    setFileError(true);
    setReady(false);
  }, []);
  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const measure = () => {
      if (element.clientWidth && element.clientHeight)
        setViewSize({ width: element.clientWidth, height: element.clientHeight });
    };
    measure();
    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : undefined;
    observer?.observe(element);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);
  const linked = useMemo(
    () =>
      drawing.pins.flatMap((pin) => {
        const item = items.find(
          (candidate) =>
            candidate.id === pin.punch_item_id &&
            candidate.project_id === project.id &&
            candidate.drawing?.id === drawing.id,
        );
        return item && pin.drawing_id === drawing.id && pin.page_number <= pageCount
          ? [{ pin, item }]
          : [];
      }),
    [drawing.pins, items, project.id, drawing.id, pageCount],
  );
  const visible = linked.filter(
    ({ pin, item }) =>
      pin.page_number === page &&
      (!status || item.status === status) &&
      (!priority || item.priority === priority) &&
      (!assignee ||
        (assignee === 'unassigned' ? !item.assignee_id : item.assignee_id === assignee)) &&
      (showClosed || item.status !== 'completed'),
  );
  useEffect(() => {
    const wanted = params.get('pin');
    if (!wanted || targetHandled.current === wanted || !ready) return;
    const target = linked.find(({ pin }) => pin.id === wanted);
    if (!target) return;
    if (page !== target.pin.page_number) {
      setReady(false);
      setPage(target.pin.page_number);
      return;
    }
    targetHandled.current = wanted;
    setShowClosed(true);
    setSelectedId(wanted);
    setFocusPin(wanted);
    setPan({
      x: (0.5 - target.pin.x) * contentSize.width * scale,
      y: (0.5 - target.pin.y) * contentSize.height * scale,
    });
  }, [params, linked, ready, page, contentSize, scale]);
  useEffect(() => {
    const target = linked.find(({ pin }) => pin.id === focusPin);
    if (target && ready)
      setPan({
        x: (0.5 - target.pin.x) * contentSize.width * scale,
        y: (0.5 - target.pin.y) * contentSize.height * scale,
      });
  }, [focusPin, linked, ready, contentSize, scale]);
  const creating = placing && mode === 'create' && canPlace;
  const createDraft = creating ? draft : null;
  const selected = createDraft ? undefined : visible.find(({ pin }) => pin.id === selectedId);
  const assignees = new Map(
    linked.flatMap(({ item }) =>
      item.assignee ? [[item.assignee.id, item.assignee.name] as const] : [],
    ),
  );
  const fit = () => {
    setFocusPin(undefined);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };
  const cancel = () => {
    setDraft(null);
    setPlacing(false);
    setMovingItem(undefined);
    viewport.current?.focus();
  };
  const changePage = (value: number) => {
    setPage(value);
    setSelectedId(undefined);
    setReady(false);
    // A new item's form and temporary pin survive page changes; tapping the new page moves the pin.
    if (!creating) cancel();
    fit();
  };
  const worldStyle = {
    width: contentSize.width,
    height: contentSize.height,
    transform: `translate(${(viewSize.width - contentSize.width * scale) / 2 + pan.x}px, ${(viewSize.height - contentSize.height * scale) / 2 + pan.y}px) scale(${scale})`,
  };
  return (
    <div
      className="drawing-viewer"
      onKeyDownCapture={(event) => {
        if (event.key === 'Escape' && placing && !draft) {
          event.preventDefault();
          cancel();
        }
      }}
    >
      <DrawingToolbar
        projectId={project.id}
        name={drawing.name}
        zoom={zoom}
        setZoom={setZoom}
        fit={fit}
        page={page}
        pageCount={pageCount}
        setPage={changePage}
        placing={placing && mode === 'link'}
        canPlace={canPlace}
        setPlacing={(value) => {
          setMode('link');
          setPlacing(value);
          setMovingItem(undefined);
          setDraft(null);
        }}
        adding={creating}
        setAdding={(value) => {
          setMode('create');
          setPlacing(value);
          setMovingItem(undefined);
          setDraft(null);
          setSelectedId(undefined);
          if (!value) viewport.current?.focus();
        }}
      />
      {notice && (
        <p role="status" className="border-b border-rule px-4 py-3 text-sm">
          {notice}
        </p>
      )}
      <div className="drawing-filters">
        {[
          {
            name: 'Filter pins by status',
            value: status,
            update: setStatus,
            options: [
              ['', 'All statuses'],
              ['open', 'Open'],
              ['in_progress', 'In Progress'],
              ['completed', 'Closed / Completed'],
            ],
          },
          {
            name: 'Filter pins by priority',
            value: priority,
            update: setPriority,
            options: [
              ['', 'All priorities'],
              ['low', 'Low'],
              ['medium', 'Medium'],
              ['high', 'High'],
              ['critical', 'Critical'],
            ],
          },
          {
            name: 'Filter pins by assignee',
            value: assignee,
            update: setAssignee,
            options: [['', 'All assignees'], ['unassigned', 'Unassigned'], ...assignees.entries()],
          },
        ].map((filter) => (
          <label key={filter.name} className="grid gap-1 text-sm">
            <span>{filter.name}</span>
            <select
              className="min-h-11 rounded-control border border-field bg-paper px-3"
              value={filter.value}
              onChange={(event) => filter.update(event.target.value)}
            >
              {filter.options.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        ))}
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={showClosed}
            onChange={(event) => setShowClosed(event.target.checked)}
          />
          Show closed / completed
        </label>
      </div>
      <div className="px-4 py-3">
        <PinLegend />
        <p className="t-meta mt-2 text-graphite">
          The current API uses Completed. Ready for Review and verified Closed states are not
          available yet.
        </p>
      </div>
      {creating && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 border-y border-rule bg-navigation-wash px-4 py-2 text-navigation"
        >
          <p>Tap the location of the issue.</p>
          <Button onClick={cancel}>Cancel</Button>
        </div>
      )}
      {placing && mode === 'link' && canPlace && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 border-y border-rule bg-navigation-wash px-4 py-2 text-navigation"
        >
          <p>
            Click a location on the drawing, or choose the center and adjust its coordinates.
            Dragging only pans.
          </p>
          <Button
            onClick={() => {
              if (ready) setDraft({ point: { x: 0.5, y: 0.5 }, page });
            }}
            disabled={!ready}
          >
            Choose center location
          </Button>
        </div>
      )}
      <div className={`drawing-workspace ${selected || createDraft ? 'has-details' : ''}`}>
        <div
          ref={viewport}
          role="region"
          aria-label="Interactive drawing canvas"
          tabIndex={0}
          className={`drawing-viewport ${placing && canPlace ? 'is-placing' : ''}`}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget) return;
            if (event.key === 'Escape') {
              cancel();
              return;
            }
            if (event.key === 'Home') {
              event.preventDefault();
              fit();
            }
            if (event.key === '+' || event.key === '=') {
              event.preventDefault();
              setZoom((value) => Math.min(8, value * 1.25));
            }
            if (event.key === '-') {
              event.preventDefault();
              setZoom((value) => Math.max(0.5, value / 1.25));
            }
            const directions: Record<string, Point> = {
              ArrowLeft: { x: 50, y: 0 },
              ArrowRight: { x: -50, y: 0 },
              ArrowUp: { x: 0, y: 50 },
              ArrowDown: { x: 0, y: -50 },
            };
            if (directions[event.key]) {
              setFocusPin(undefined);
              event.preventDefault();
              const delta = directions[event.key];
              setPan((current) => ({ x: current.x + delta.x, y: current.y + delta.y }));
            }
            if (event.key === 'Enter' && placing && ready && canPlace) {
              event.preventDefault();
              setDraft({ point: { x: 0.5, y: 0.5 }, page });
            }
          }}
          onPointerDown={(event) => {
            if (event.button !== 0 || gesture.current || fileError) return;
            gesture.current = {
              pointerId: event.pointerId,
              start: { x: event.clientX, y: event.clientY },
              pan,
              moved: false,
            };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            const current = gesture.current;
            if (!current || current.pointerId !== event.pointerId) return;
            const point = { x: event.clientX, y: event.clientY };
            current.moved ||= isDrag(current.start, point);
            if (current.moved) setFocusPin(undefined);
            if (current.moved)
              setPan({
                x: current.pan.x + point.x - current.start.x,
                y: current.pan.y + point.y - current.start.y,
              });
          }}
          onPointerCancel={() => {
            gesture.current = null;
          }}
          onLostPointerCapture={() => {
            gesture.current = null;
          }}
          onPointerUp={(event) => {
            const current = gesture.current;
            gesture.current = null;
            if (!current || current.pointerId !== event.pointerId) return;
            if (event.currentTarget.hasPointerCapture(event.pointerId))
              event.currentTarget.releasePointerCapture(event.pointerId);
            if (
              current.moved ||
              isDrag(current.start, { x: event.clientX, y: event.clientY }) ||
              !placing ||
              !canPlace ||
              !ready ||
              !world.current
            )
              return;
            const point = drawingPoint(
              { x: event.clientX, y: event.clientY },
              world.current.getBoundingClientRect(),
            );
            if (point) setDraft({ point, page });
          }}
        >
          {!ready && !fileError && (
            <p role="status" className="drawing-canvas-message">
              Rendering drawing…
            </p>
          )}
          {fileError && (
            <div className="drawing-canvas-message">
              <p>
                Couldn't render this drawing. It may be damaged or its file URL may have expired.
              </p>
              <Button
                className="mt-3"
                onClick={() => {
                  setSourceUrl(drawing.file_url);
                  setAttempt((value) => value + 1);
                  setFileError(false);
                }}
              >
                Reload Drawing
              </Button>
            </div>
          )}
          <div
            ref={world}
            data-testid="drawing-content"
            className="drawing-world"
            style={{ ...worldStyle, visibility: ready ? 'visible' : 'hidden' }}
          >
            <DrawingSurface
              key={attempt}
              url={sourceUrl}
              page={page}
              scale={scale}
              onSize={onSize}
              onPages={setPageCount}
              onReady={onReady}
              onError={onError}
            />
            {visible.map(({ pin, item }) => (
              <PinMarker
                key={pin.id}
                x={pin.x}
                y={pin.y}
                scale={scale}
                status={item.status}
                number={item.item_number}
                title={item.title}
                selected={selectedId === pin.id}
                onSelect={() => {
                  // Keep an unsaved new item's form; Cancel it first to open another pin.
                  if (createDraft) return;
                  setSelectedId(pin.id);
                  setFocusPin(undefined);
                  setPlacing(false);
                  setMovingItem(undefined);
                }}
              />
            ))}
            {draft && draft.page === page && canPlace && (
              <span
                aria-label="Temporary pin location"
                className="drawing-draft"
                style={{
                  left: `${draft.point.x * 100}%`,
                  top: `${draft.point.y * 100}%`,
                  transform: `translate(-50%, -50%) scale(${1 / scale})`,
                }}
              >
                +
              </span>
            )}
          </div>
        </div>
        {selected && (
          <PinDetails
            project={project}
            drawingId={drawing.id}
            itemId={selected.item.id}
            onClose={() => {
              setFocusPin(undefined);
              setSelectedId(undefined);
              viewport.current?.focus();
            }}
            canMove={canMove}
            canRemove={permissions.canRemovePins && !drawing.is_archived}
            pinId={selected.pin.id}
            onRemoved={() => {
              setSelectedId(undefined);
              setNotice('Pin removed. The punch item has been kept.');
            }}
            onMove={() => {
              setMode('link');
              setMovingItem(selected.item.id);
              setPlacing(true);
              viewport.current?.focus();
            }}
          />
        )}
        {createDraft && (
          <CreateItemPanel
            project={project}
            drawing={drawing}
            draft={createDraft}
            onCancel={cancel}
            onSaved={(item, photoCount) => {
              if (createDraft.page !== page) {
                setPage(createDraft.page);
                setReady(false);
              }
              setSelectedId(item.pin?.id);
              setNotice(
                `Punch item #${item.item_number} created.` +
                  (photoCount
                    ? ` Uploading ${photoCount} ${photoCount === 1 ? 'photo' : 'photos'}…`
                    : ''),
              );
              cancel();
            }}
          />
        )}
      </div>
      <p className="t-meta px-4 py-3 text-graphite">
        {visible.length} permitted pins on page {page}. Drag to pan. Keyboard: arrow keys to pan,
        +/− to zoom, Home to fit.
      </p>
      {draft && canPlace && mode === 'link' && (
        <PinPlacementDialog
          project={project}
          drawing={drawing}
          items={items}
          initialPoint={draft.point}
          page={draft.page}
          movingItem={movingItem}
          onPoint={(point) => setDraft((current) => (current ? { ...current, point } : null))}
          onCancel={cancel}
          onSaved={(pinId) => {
            setSelectedId(pinId);
            setNotice(movingItem ? 'Pin moved successfully.' : 'Pin saved successfully.');
            cancel();
          }}
        />
      )}
    </div>
  );
}
