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
import { getMockItems } from '../../mocks/items';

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
    await user.click(screen.getByRole('button', { name: 'Place Pin' }));
    await user.keyboard('{Escape}');
    expect(screen.getByRole('button', { name: 'Place Pin' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel Placement' })).not.toBeInTheDocument();
  });
  it.each(['dana', 'priya'])(
    'links an unpinned item through POST for %s without creating another item',
    async (userId) => {
      const result = await openViewer(userId);
      const item = await api<{ id: string }>('/projects/P1/punch-items', {
        method: 'POST',
        body: JSON.stringify({ title: 'Unpinned work', category: 'other', description: null }),
      });
      await result.client.invalidateQueries({ queryKey: ['drawing-items'] });
      const user = userEvent.setup();
      await user.click(screen.getByRole('button', { name: 'Place Pin' }));
      await user.click(screen.getByRole('button', { name: 'Choose center location' }));
      // Refresh query after creating the existing item outside the viewer.
      await waitFor(() =>
        expect(screen.getByRole('option', { name: /Unpinned work/ })).toBeInTheDocument(),
      );
      await user.type(screen.getByLabelText('Search punch items'), 'Unpinned');
      await user.selectOptions(screen.getByLabelText('Punch item'), item.id);
      await user.click(screen.getByRole('button', { name: 'Save Pin' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(await screen.findByText('Pin saved successfully.')).toBeInTheDocument();
      const saved = await api<{ pin: { drawing_id: string; x: number; y: number } }>(
        '/punch-items/' + item.id,
      );
      expect(saved.pin).toMatchObject({ drawing_id: 'd-a101', x: 0.5, y: 0.5 });
    },
  );
  it('confirms removal without deleting the item, and can link it again', async () => {
    await openViewer();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Item 14, Leaking/ }));
    await user.click(await screen.findByRole('button', { name: 'Remove Pin' }));
    const dialog = screen.getByRole('dialog', { name: 'Remove Pin?' });
    await user.click(within(dialog).getByRole('button', { name: 'Remove Pin' }));
    await screen.findByText('Pin removed. The punch item has been kept.');
    const item = await api<{ pin: null; title: string }>('/punch-items/i14');
    expect(item.pin).toBeNull();
    expect(item.title).toBe('Leaking sink trap under lab sink');
    await user.click(screen.getByRole('button', { name: 'Place Pin' }));
    await user.click(screen.getByRole('button', { name: 'Choose center location' }));
    await user.selectOptions(screen.getByLabelText('Punch item'), 'i14');
    await user.click(screen.getByRole('button', { name: 'Save Pin' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByRole('button', { name: /Item 14, Leaking/ })).toBeInTheDocument();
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
  it('confirms an existing pin location and reads it back from the API', async () => {
    await openViewer();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Place Pin' }));
    await user.click(screen.getByRole('button', { name: 'Choose center location' }));
    const dialog = screen.getByRole('dialog', { name: 'Link Pin to Punch Item' });
    await user.selectOptions(within(dialog).getByLabelText('Punch item'), 'i14');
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
  it('does not save on cancel and does not fabricate linking to another drawing', async () => {
    server.use(
      http.get('*/projects/P1/punch-items', () => {
        const items = getMockItems()
          .filter((item) => item.project_id === 'P1')
          .map((item) =>
            item.id === 'i3'
              ? { ...item, drawing: { id: 'another-drawing', name: 'Another drawing' } }
              : item,
          );
        return HttpResponse.json({ items, total: items.length });
      }),
    );
    await openViewer();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Place Pin' }));
    await user.click(screen.getByRole('button', { name: 'Choose center location' }));
    const dialog = screen.getByRole('dialog');
    await user.selectOptions(within(dialog).getByLabelText('Punch item'), 'i3');
    expect(within(dialog).getByRole('button', { name: 'Save Pin' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(
      within(dialog).getByText(/Remove its existing pin before linking another location/),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(sessionStorage.getItem('punchlist-demo-pin:i14')).toBeNull();
  });
  it('keeps the placement dialog open after a failed save and allows retry', async () => {
    window.history.replaceState({}, '', '/?mockDelay=0&mockFail=pin-save');
    await openViewer();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Place Pin' }));
    await user.click(screen.getByRole('button', { name: 'Choose center location' }));
    await user.selectOptions(screen.getByLabelText('Punch item'), 'i14');
    await user.click(screen.getByRole('button', { name: 'Save Pin' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The pin could not be saved.');
    window.history.replaceState({}, '', '/?mockDelay=0');
    await user.click(screen.getByRole('button', { name: 'Save Pin' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
  it('derives pin color from refreshed item status, and can show/hide completed pins', async () => {
    const result = await openViewer();
    const user = userEvent.setup();
    const item = await api<{ version: number }>('/punch-items/i14');
    await api('/punch-items/i14/status', {
      method: 'PATCH',
      body: JSON.stringify({ status: 'completed', version: item.version }),
    });
    await result.client.invalidateQueries({ queryKey: ['drawing-items'] });
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: /Item 14, Leaking sink trap/ }),
      ).not.toBeInTheDocument(),
    );
    await user.click(screen.getByRole('checkbox', { name: 'Show closed / completed' }));
    const pin = await screen.findByRole('button', { name: /Item 14,.*Completed/ });
    expect(pin.querySelector('path')).toHaveAttribute('fill', '#16A34A');
  });
  it('ignores a drag in placement mode', async () => {
    await openViewer();
    await userEvent.click(screen.getByRole('button', { name: 'Place Pin' }));
    const canvas = screen.getByRole('region', { name: 'Interactive drawing canvas' });
    fireEvent.pointerDown(canvas, { pointerId: 1, button: 0, clientX: 200, clientY: 200 });
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 300, clientY: 250 });
    fireEvent.pointerUp(canvas, { pointerId: 1, clientX: 300, clientY: 250 });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  it('limits collaborators to own pins and hides write actions', async () => {
    await openViewer('marcus');
    expect(screen.queryByRole('button', { name: 'Place Pin' })).not.toBeInTheDocument();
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
