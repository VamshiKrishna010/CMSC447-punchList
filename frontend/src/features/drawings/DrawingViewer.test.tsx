import { useEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { renderSignedIn } from '../../test/render';
import { server } from '../../test/setup';
import { api } from '../../lib/apiClient';
import { DrawingViewerPage } from './DrawingViewer';
import type { Size } from './viewerModel';

// Rendering itself is checked in Chromium. Component tests exercise real API
// hooks, access boundaries, placement, persistence, filtering and interaction.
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

async function openViewer(userId = 'dana', path = '/projects/P1/drawings/d-a101') {
  const result = await renderSignedIn(
    <Routes>
      <Route path="/projects/:projectId/drawings/:drawingId" element={<DrawingViewerPage />} />
    </Routes>,
    userId,
    path,
  );
  await screen.findByRole('heading', { level: 1, name: 'A-101 First Floor Plan' });
  await screen.findByRole('region', { name: 'Interactive drawing canvas' });
  return result;
}

describe('Drawing viewer', () => {
  it('cancels placement with Escape while the toolbar button still has focus', async () => {
    await openViewer();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: '+ Add Item' }));
    expect(screen.getByRole('button', { name: '+ Add Item' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.getByRole('button', { name: '+ Add Item' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.queryByText('Tap the location of the issue.')).not.toBeInTheDocument();
  });
  it.each(['dana', 'priya'])(
    'keeps every pin on its item for %s: Move only, no Place Pin or Remove Pin (BR-01)',
    async (userId) => {
      await openViewer(userId);
      const user = userEvent.setup();
      expect(screen.queryByRole('button', { name: 'Place Pin' })).not.toBeInTheDocument();
      await user.click(await screen.findByRole('button', { name: /Item 14, Leaking/ }));
      await screen.findByRole('heading', { name: 'Leaking sink trap under lab sink' });
      expect(screen.getByRole('button', { name: 'Move Pin' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Remove Pin' })).not.toBeInTheDocument();
      // The API refuses too, the same way the backend does.
      await expect(api('/pins/pin-i14', { method: 'DELETE' })).rejects.toMatchObject({
        status: 409,
        code: 'pin_required',
      });
      expect((await api<{ pin: { id: string } }>('/punch-items/i14')).pin.id).toBe('pin-i14');
    },
  );
  it('rejects creating an item without a pin, the same way the backend does', async () => {
    await openViewer();
    await expect(
      api('/projects/P1/punch-items', {
        method: 'POST',
        body: JSON.stringify({ title: 'No location', category: 'other', description: null }),
      }),
    ).rejects.toMatchObject({ status: 422, code: 'validation' });
  });
  it('opens a permitted deep link on the pin page with selected details', async () => {
    await openViewer('marcus', '/projects/P1/drawings/d-a101?page=2&pin=pin-i9');
    expect(
      await screen.findByRole('heading', { name: 'Loose diffuser grille in mechanical room' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Item 9, Loose/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
  it('opens an authorized drawing, navigates PDF pages, filters and shows details', async () => {
    await openViewer();
    const user = userEvent.setup();
    const first = await screen.findByRole('button', { name: /Item 14, Leaking sink trap/ });
    await user.click(first);
    expect(
      await screen.findByRole('heading', { name: 'Leaking sink trap under lab sink' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View Full Punch Item' })).toHaveAttribute(
      'href',
      '/projects/P1/items/i14',
    );
    await user.click(screen.getByRole('button', { name: 'Close pin details' }));
    await user.click(screen.getByRole('button', { name: 'Next drawing page' }));
    expect(
      screen.queryByRole('button', { name: /Item 14, Leaking sink trap/ }),
    ).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /Item 7, Water stain/ })).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Filter pins by priority'), 'high');
    expect(screen.queryByRole('button', { name: /Item 7, Water stain/ })).not.toBeInTheDocument();
  });
  it('zooms out to 25% from the toolbar and the keyboard, then stops (SRS 4.4.4)', async () => {
    await openViewer();
    const user = userEvent.setup();
    const zoomOut = screen.getByRole('button', { name: 'Zoom out' });
    const zoom = screen.getByRole('status', { name: 'Drawing zoom' });
    for (let step = 0; step < 3; step += 1) await user.click(zoomOut);
    expect(zoom).toHaveTextContent('51%');
    expect(zoomOut).not.toHaveAttribute('aria-disabled', 'true');
    for (let step = 0; step < 4; step += 1) await user.click(zoomOut);
    expect(zoom).toHaveTextContent('25%');
    expect(zoomOut).toHaveAttribute('aria-disabled', 'true');
    await user.click(screen.getByRole('button', { name: 'Reset Zoom' }));
    expect(zoom).toHaveTextContent('100%');
    const canvas = screen.getByRole('region', { name: 'Interactive drawing canvas' });
    canvas.focus();
    for (let step = 0; step < 10; step += 1) await user.keyboard('-');
    expect(zoom).toHaveTextContent('25%');
    await user.keyboard('+');
    expect(zoom).toHaveTextContent('31%');
  });
  it('moves an existing pin and reads the new location back from the API', async () => {
    await openViewer();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Item 14, Leaking/ }));
    await user.click(await screen.findByRole('button', { name: 'Move Pin' }));
    await user.click(screen.getByRole('button', { name: 'Choose center location' }));
    const dialog = screen.getByRole('dialog', { name: 'Move Pin' });
    await user.clear(within(dialog).getByLabelText('Across (%)'));
    await user.type(within(dialog).getByLabelText('Across (%)'), '42');
    await user.click(within(dialog).getByRole('button', { name: 'Save Pin' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const drawing = await api<{
      pins: { id: string; x: number; y: number; page_number: number }[];
    }>('/drawings/d-a101');
    expect(drawing.pins.find((pin) => pin.id === 'pin-i14')).toMatchObject({
      x: 0.42,
      y: 0.5,
      page_number: 1,
    });
    expect(screen.getByRole('button', { name: /Item 14, Leaking sink trap/ })).toHaveStyle({
      left: '42%',
      top: '50%',
    });
  });
  it('does not move the pin on cancel', async () => {
    await openViewer();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Item 14, Leaking/ }));
    await user.click(await screen.findByRole('button', { name: 'Move Pin' }));
    await user.click(screen.getByRole('button', { name: 'Choose center location' }));
    const dialog = screen.getByRole('dialog', { name: 'Move Pin' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const item = await api<{ pin: { x: number; y: number } }>('/punch-items/i14');
    expect(item.pin).not.toMatchObject({ x: 0.5, y: 0.5 });
  });
  it('keeps the placement dialog open after a failed save and allows retry', async () => {
    window.history.replaceState({}, '', '/?mockDelay=0&mockFail=pin-save');
    await openViewer();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Item 14, Leaking/ }));
    await user.click(await screen.findByRole('button', { name: 'Move Pin' }));
    await user.click(screen.getByRole('button', { name: 'Choose center location' }));
    await user.click(screen.getByRole('button', { name: 'Save Pin' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The pin could not be moved.');
    window.history.replaceState({}, '', '/?mockDelay=0');
    await user.click(screen.getByRole('button', { name: 'Save Pin' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
  it('derives pin color from refreshed item status, and can show/hide closed pins', async () => {
    const result = await openViewer();
    const user = userEvent.setup();
    const item = await api<{ version: number }>('/punch-items/i14');
    await api('/punch-items/i14/status', {
      method: 'PATCH',
      body: JSON.stringify({ status: 'ready_for_review', version: item.version }),
    });
    await api('/punch-items/i14/status', {
      method: 'PATCH',
      body: JSON.stringify({ status: 'closed', version: item.version + 1 }),
    });
    await result.client.invalidateQueries({ queryKey: ['drawing-items'] });
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: /Item 14, Leaking sink trap/ }),
      ).not.toBeInTheDocument(),
    );
    await user.click(screen.getByRole('checkbox', { name: 'Show closed' }));
    const pin = await screen.findByRole('button', { name: /Item 14,.*Closed/ });
    expect(pin.querySelector('path')).toHaveAttribute('fill', '#6B7280');
  });
  it('ignores a drag in placement mode', async () => {
    await openViewer();
    await userEvent.click(screen.getByRole('button', { name: '+ Add Item' }));
    const canvas = screen.getByRole('region', { name: 'Interactive drawing canvas' });
    fireEvent.pointerDown(canvas, { pointerId: 1, button: 0, clientX: 200, clientY: 200 });
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 300, clientY: 250 });
    fireEvent.pointerUp(canvas, { pointerId: 1, clientX: 300, clientY: 250 });
    expect(screen.queryByRole('complementary', { name: 'New punch item' })).not.toBeInTheDocument();
  });
  it('limits collaborators to own pins and hides write actions', async () => {
    await openViewer('marcus');
    expect(screen.queryByRole('button', { name: '+ Add Item' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Item 14/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next drawing page' }));
    await userEvent.click(await screen.findByRole('button', { name: /Item 9, Loose diffuser/ }));
    await screen.findByRole('heading', { name: 'Loose diffuser grille in mechanical room' });
    expect(screen.queryByRole('button', { name: 'Move Pin' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove Pin' })).not.toBeInTheDocument();
  });
  it('rejects drawings from other projects before rendering file or item information', async () => {
    server.use(
      http.get('*/drawings/d-a101', () =>
        HttpResponse.json({
          id: 'd-a101',
          project_id: 'P2',
          name: 'Secret drawing',
          sheet_number: null,
          page_count: 1,
          file_size_bytes: 100,
          upload_date: new Date().toISOString(),
          uploaded_by: 'Secret uploader',
          is_archived: false,
          thumbnail_url: null,
          item_count: 0,
          file_url: '/secret.pdf',
          pins: [],
        }),
      ),
    );
    await renderSignedIn(
      <Routes>
        <Route path="/projects/:projectId/drawings/:drawingId" element={<DrawingViewerPage />} />
      </Routes>,
      'dana',
      '/projects/P1/drawings/d-a101',
    );
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load the drawing");
    expect(screen.queryByText('Secret drawing')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: 'Interactive drawing canvas' }),
    ).not.toBeInTheDocument();
  });
});
