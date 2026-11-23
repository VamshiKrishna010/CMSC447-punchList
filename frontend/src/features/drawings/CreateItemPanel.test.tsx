import { useEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { renderSignedIn } from '../../test/render';
import { server } from '../../test/setup';
import { api, ApiError } from '../../lib/apiClient';
import { toISODate } from '../../lib/dates';
import { DrawingViewerPage } from './DrawingViewer';
import type { Size } from './viewerModel';

// SRS 4.5.1–4.5.5 and Use Case 2: create a punch item and its pin from the drawing viewer.
// PDF rendering is checked in Chromium; here the surface reports a fixed size and two pages.
vi.mock('./DrawingSurface', () => ({
  DrawingSurface: ({
    onSize,
    onPages,
    onReady,
    page,
    scale,
  }: {
    onSize: (size: Size) => void;
    onPages: (pages: number) => void;
    onReady: (ready: boolean) => void;
    page: number;
    scale: number;
  }) => {
    useEffect(() => {
      onSize({ width: 1000, height: 700 });
      onPages(2);
      onReady(true);
    }, [onSize, onPages, onReady, page, scale]);
    return <div aria-label="Rendered PDF test surface" />;
  },
}));

type Saved = {
  id: string;
  item_number: number;
  status: string;
  priority: string;
  location: string | null;
  due_date: string | null;
  assignee_id: string | null;
  pin: { drawing_id: string; page_number: number; x: number; y: number } | null;
};

async function openViewer(userId = 'dana') {
  await renderSignedIn(
    <Routes>
      <Route path="/projects/:projectId/drawings/:drawingId" element={<DrawingViewerPage />} />
    </Routes>,
    userId,
    '/projects/P1/drawings/d-a101',
  );
  await screen.findByRole('heading', { level: 1, name: 'A-101 First Floor Plan' });
  return screen.findByRole('region', { name: 'Interactive drawing canvas' });
}

// jsdom has no layout. The drawing's on-screen box is what a real browser reports after
// zoom and pan transforms, so ratios are computed against it.
function layoutDrawing(rect: { left: number; top: number; width: number; height: number }) {
  vi.spyOn(screen.getByTestId('drawing-content'), 'getBoundingClientRect').mockReturnValue({
    ...rect,
    x: rect.left,
    y: rect.top,
    right: rect.left + rect.width,
    bottom: rect.top + rect.height,
    toJSON: () => ({}),
  });
}

function tap(canvas: HTMLElement, clientX: number, clientY: number) {
  fireEvent.pointerDown(canvas, { pointerId: 1, button: 0, clientX, clientY });
  fireEvent.pointerUp(canvas, { pointerId: 1, button: 0, clientX, clientY });
}

function countCreateRequests() {
  const calls: unknown[] = [];
  server.events.on('request:start', async ({ request }) => {
    if (request.method === 'POST' && /\/projects\/P1\/punch-items$/.test(request.url))
      calls.push(await request.clone().json());
  });
  return calls;
}

async function placeAndOpenForm(canvas: HTMLElement) {
  await userEvent.click(screen.getByRole('button', { name: '+ Add Item' }));
  layoutDrawing({ left: 0, top: 0, width: 1000, height: 700 });
  tap(canvas, 300, 140);
  return screen.findByRole('complementary', { name: 'New punch item' });
}

describe('Create punch item from the drawing viewer', () => {
  afterEach(() => {
    server.events.removeAllListeners();
    vi.restoreAllMocks();
  });

  it.each(['dana', 'priya'])('shows + Add Item to %s (Admin / Power Collaborator)', async (id) => {
    await openViewer(id);
    expect(screen.getByRole('button', { name: '+ Add Item' })).toBeInTheDocument();
  });

  it('hides + Add Item from Collaborators, and the API refuses them (alt flow 1a)', async () => {
    await openViewer('marcus');
    expect(screen.queryByRole('button', { name: '+ Add Item' })).not.toBeInTheDocument();
    const attempt = api('/projects/P1/punch-items', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Not allowed',
        category: 'other',
        description: null,
        pin: { drawing_id: 'd-a101', page_number: 1, x: 0.5, y: 0.5 },
      }),
    });
    await expect(attempt).rejects.toBeInstanceOf(ApiError);
    await expect(attempt).rejects.toMatchObject({ status: 403 });
  });

  it('enters placement mode with a hint, and exits with Escape or Cancel', async () => {
    const canvas = await openViewer();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: '+ Add Item' }));
    expect(screen.getByText('Tap the location of the issue.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '+ Add Item' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.keyboard('{Escape}');
    expect(screen.queryByText('Tap the location of the issue.')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '+ Add Item' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Tap the location of the issue.')).not.toBeInTheDocument();
    // Out of placement mode, tapping the drawing does nothing.
    layoutDrawing({ left: 0, top: 0, width: 1000, height: 700 });
    tap(canvas, 300, 140);
    expect(screen.queryByRole('complementary', { name: 'New punch item' })).not.toBeInTheDocument();
  });

  it('records ratio coordinates independent of zoom, on the page where the pin was placed', async () => {
    const canvas = await openViewer();
    const user = userEvent.setup();
    const calls = countCreateRequests();
    await user.click(screen.getByRole('button', { name: 'Zoom in' }));
    await user.click(screen.getByRole('button', { name: 'Zoom in' }));
    await user.click(screen.getByRole('button', { name: '+ Add Item' }));
    // Zoomed and panned: the drawing is drawn 2000×1400 starting at (100, 50).
    layoutDrawing({ left: 100, top: 50, width: 2000, height: 1400 });
    tap(canvas, 600, 400);
    expect(await screen.findByText(/25\.0% across, 25\.0% down/)).toBeInTheDocument();
    expect(screen.getByLabelText('Temporary pin location')).toHaveStyle({
      left: '25%',
      top: '25%',
    });

    // Move to page 2 at a different zoom, then tap again; the form stays open.
    await user.click(screen.getByRole('button', { name: 'Next drawing page' }));
    await user.click(screen.getByRole('button', { name: 'Zoom out' }));
    layoutDrawing({ left: -50, top: 10, width: 800, height: 560 });
    tap(canvas, 550, 430);
    const form = await screen.findByRole('complementary', { name: 'New punch item' });
    expect(within(form).getByText(/Page 2 · 75\.0% across, 75\.0% down/)).toBeInTheDocument();

    await user.type(within(form).getByLabelText('Title (required)'), 'Cracked tile');
    await user.selectOptions(within(form).getByLabelText('Category (required)'), 'finishes');
    await user.click(within(form).getByRole('button', { name: 'Save Item' }));
    await screen.findByText(/Punch item #\d+ created\./);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      pin: { drawing_id: 'd-a101', page_number: 2, x: 0.75, y: 0.75 },
    });
  });

  it('validates required fields as the user types and blocks Save when missing (alt flow 4a)', async () => {
    const canvas = await openViewer();
    const user = userEvent.setup();
    const calls = countCreateRequests();
    const form = await placeAndOpenForm(canvas);
    const title = within(form).getByLabelText('Title (required)');
    await user.type(title, 'A');
    expect(within(form).queryByText('Enter a title.')).not.toBeInTheDocument();
    await user.clear(title);
    expect(within(form).getByText('Enter a title.')).toBeInTheDocument();
    expect(title).toHaveAttribute('aria-invalid', 'true');

    await user.click(within(form).getByRole('button', { name: 'Save Item' }));
    const category = within(form).getByLabelText('Category (required)');
    expect(category).toHaveAttribute('aria-invalid', 'true');
    expect(within(form).getByText('Choose a category.')).toBeInTheDocument();
    expect(title).toHaveFocus();
    expect(calls).toHaveLength(0);

    await user.type(title, 'Paint scuff');
    expect(title).toHaveAttribute('aria-invalid', 'false');
    await user.selectOptions(category, 'finishes');
    expect(category).toHaveAttribute('aria-invalid', 'false');

    const due = within(form).getByLabelText('Due date');
    fireEvent.change(due, { target: { value: '2000-01-01' } });
    expect(within(form).getByText('Due date cannot be in the past.')).toBeInTheDocument();
    await user.click(within(form).getByRole('button', { name: 'Save Item' }));
    expect(calls).toHaveLength(0);
  });

  it('saves item and pin together and shows a red numbered pin with its details', async () => {
    const canvas = await openViewer();
    const user = userEvent.setup();
    const calls = countCreateRequests();
    const form = await placeAndOpenForm(canvas);
    const tomorrow = toISODate(new Date(Date.now() + 86_400_000));
    await user.type(within(form).getByLabelText('Title (required)'), 'Missing outlet cover');
    await user.selectOptions(within(form).getByLabelText('Category (required)'), 'electrical');
    await user.type(within(form).getByLabelText('Description'), 'Cover plate missing.');
    await user.type(within(form).getByLabelText('Location'), 'Room 214, north wall');
    expect(within(form).getByLabelText('Priority')).toHaveValue('medium');
    await user.selectOptions(within(form).getByLabelText('Priority'), 'high');
    fireEvent.change(within(form).getByLabelText('Due date'), { target: { value: tomorrow } });
    await waitFor(() =>
      expect(within(form).getByRole('option', { name: /^Marcus/ })).toBeInTheDocument(),
    );
    await user.selectOptions(within(form).getByLabelText('Assignee'), 'marcus');
    await user.click(within(form).getByRole('button', { name: 'Save Item' }));

    const notice = await screen.findByText(/Punch item #(\d+) created\./);
    const number = Number(/#(\d+)/.exec(notice.textContent ?? '')![1]);
    expect(screen.queryByRole('complementary', { name: 'New punch item' })).not.toBeInTheDocument();
    expect(calls).toHaveLength(1);
    const pin = await screen.findByRole('button', {
      name: `Item ${number}, Missing outlet cover, Open`,
    });
    expect(pin).toHaveStyle({ left: '30%', top: '20%' });
    expect(pin.querySelector('path')).toHaveAttribute('fill', '#DC2626');
    expect(pin).toHaveAttribute('aria-pressed', 'true');
    // SRS 4.5.5: the new pin's detail panel opens without leaving the drawing.
    expect(
      await screen.findByRole('heading', { name: 'Missing outlet cover' }),
    ).toBeInTheDocument();

    const { items } = await api<{ items: Saved[] }>('/projects/P1/punch-items?limit=500');
    const saved = items.find((item) => item.item_number === number)!;
    expect(saved).toMatchObject({
      status: 'open',
      priority: 'high',
      location: 'Room 214, north wall',
      due_date: tomorrow,
      assignee_id: 'marcus',
      pin: { drawing_id: 'd-a101', page_number: 1, x: 0.3, y: 0.2 },
    });
    const history = await api<{ action: string }[]>(`/punch-items/${saved.id}/history`);
    expect(history.map((entry) => entry.action)).toContain('Created');
  });

  it('keeps the form and pin after a failed save and retries without retyping (alt flow 6a)', async () => {
    window.history.replaceState({}, '', '/?mockDelay=0&mockFail=item-create');
    const canvas = await openViewer();
    const user = userEvent.setup();
    const form = await placeAndOpenForm(canvas);
    await user.type(within(form).getByLabelText('Title (required)'), 'Door does not latch');
    await user.selectOptions(within(form).getByLabelText('Category (required)'), 'architectural');
    await user.click(within(form).getByRole('button', { name: 'Save Item' }));

    expect(await within(form).findByRole('alert')).toHaveTextContent(
      "Couldn't save the item. Your entries and pin are kept.",
    );
    expect(within(form).getByLabelText('Title (required)')).toHaveValue('Door does not latch');
    expect(within(form).getByLabelText('Category (required)')).toHaveValue('architectural');
    expect(screen.getByLabelText('Temporary pin location')).toBeInTheDocument();

    window.history.replaceState({}, '', '/?mockDelay=0');
    const calls = countCreateRequests();
    await user.click(within(form).getByRole('button', { name: 'Save Item' }));
    await screen.findByText(/Punch item #\d+ created\./);
    expect(calls).toHaveLength(1);
    expect(
      await screen.findByRole('button', { name: /Door does not latch, Open/ }),
    ).toBeInTheDocument();
  });
});
