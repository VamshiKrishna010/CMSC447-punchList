import { Button } from '../../components/Button';

export function DrawingToolbar({
  projectId,
  name,
  zoom,
  setZoom,
  fit,
  page,
  pageCount,
  setPage,
  placing,
  setPlacing,
  adding,
  setAdding,
  canPlace,
}: {
  projectId: string;
  name: string;
  zoom: number;
  setZoom: (value: number) => void;
  fit: () => void;
  page: number;
  pageCount: number;
  setPage: (value: number) => void;
  placing: boolean;
  setPlacing: (value: boolean) => void;
  adding: boolean;
  setAdding: (value: boolean) => void;
  canPlace: boolean;
}) {
  return (
    <header className="drawing-toolbar">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <Button variant="quiet" to={`/projects/${projectId}/drawings`}>
          Back to Drawings
        </Button>
        <h1 className="t-h2 min-w-0 break-words">{name}</h1>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          aria-label="Zoom out"
          disabled={zoom <= 0.5}
          onClick={() => setZoom(Math.max(0.5, zoom / 1.25))}
        >
          −
        </Button>
        <output aria-label="Drawing zoom" className="min-w-14 text-center text-sm">
          {Math.round(zoom * 100)}%
        </output>
        <Button
          aria-label="Zoom in"
          disabled={zoom >= 8}
          onClick={() => setZoom(Math.min(8, zoom * 1.25))}
        >
          +
        </Button>
        <Button onClick={fit}>Fit to Screen</Button>
        <Button
          onClick={() => {
            setZoom(1);
            fit();
          }}
        >
          Reset Zoom
        </Button>
        {pageCount > 1 && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              aria-label="Previous drawing page"
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            >
              Previous
            </Button>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              Page
              <input
                className="w-16 rounded-control border border-field bg-paper px-2 py-2"
                type="number"
                min={1}
                max={pageCount}
                value={page}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  if (Number.isInteger(value) && value >= 1 && value <= pageCount) setPage(value);
                }}
              />
              of {pageCount}
            </label>
            <Button
              aria-label="Next drawing page"
              disabled={page >= pageCount}
              onClick={() => setPage(page + 1)}
            >
              Next
            </Button>
          </div>
        )}
        {/* SRS 4.5.1 / UC2: Admins and Power Collaborators create items from the drawing. */}
        {canPlace && (
          <Button variant="primary" aria-pressed={adding} onClick={() => setAdding(!adding)}>
            + Add Item
          </Button>
        )}
        {canPlace && (
          <Button variant="secondary" aria-pressed={placing} onClick={() => setPlacing(!placing)}>
            {placing ? 'Cancel Placement' : 'Place Pin'}
          </Button>
        )}
      </div>
    </header>
  );
}
