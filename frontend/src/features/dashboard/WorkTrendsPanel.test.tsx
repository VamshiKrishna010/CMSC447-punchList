import { describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '../../test/setup';
import { renderSignedIn } from '../../test/render';
import { workTrendsFor } from '../../mocks/workTrends';
import { WorkTrendsPanel } from './WorkTrendsPanel';

describe('Work trends panel', () => {
  it('shows two series, daily values, totals, and due counts', async () => {
    await renderSignedIn(<WorkTrendsPanel />);
    const slider = await screen.findByRole('slider', { name: 'Inspect work history' });
    expect(slider).toHaveAttribute('aria-valuetext', expect.stringContaining('1 added, 5 pending'));
    expect(screen.getByText('Added', { exact: true })).toBeInTheDocument();
    expect(screen.getByText('Pending', { exact: true })).toBeInTheDocument();
    expect(screen.getByText(/added in 14 days/)).toHaveTextContent(
      '8 added in 14 days. 5 still pending.',
    );
    await waitFor(() => expect(screen.getByText(/due today/)).toHaveTextContent('1 due today'));
    expect(screen.getByText(/overdue/)).toHaveTextContent('2 overdue');
  });
  it('supports arrow keys, Home, End, and previous/next day controls', async () => {
    const user = userEvent.setup();
    await renderSignedIn(<WorkTrendsPanel />);
    const slider = await screen.findByRole('slider', { name: 'Inspect work history' });
    slider.focus();
    await user.keyboard('{ArrowLeft}');
    expect(slider).toHaveAttribute('aria-valuenow', '12');
    const previous = workTrendsFor('dana').points[12];
    expect(slider).toHaveAttribute(
      'aria-valuetext',
      expect.stringContaining(`${previous.added} added, ${previous.pending} pending`),
    );
    await user.keyboard('{Home}{ArrowLeft}');
    expect(slider).toHaveAttribute('aria-valuenow', '0');
    expect(screen.getByRole('button', { name: 'Previous chart day' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await user.click(screen.getByRole('button', { name: 'Next chart day' }));
    expect(slider).toHaveAttribute('aria-valuenow', '1');
    await user.click(screen.getByRole('button', { name: 'Previous chart day' }));
    expect(slider).toHaveAttribute('aria-valuenow', '0');
    slider.focus();
    await user.keyboard('{End}{ArrowRight}');
    expect(slider).toHaveAttribute('aria-valuenow', '13');
  });
  it('shows a helpful empty state when there is no work history', async () => {
    server.use(
      http.get('*/me/punch-items', () => HttpResponse.json([])),
      http.get('*/me/work-trends', () =>
        HttpResponse.json({
          points: workTrendsFor('dana').points.map((point) => ({ ...point, added: 0, pending: 0 })),
        }),
      ),
    );
    await renderSignedIn(<WorkTrendsPanel />);
    expect(await screen.findByText('No work activity yet')).toBeInTheDocument();
    expect(screen.queryByRole('slider')).not.toBeInTheDocument();
  });
  it('shows a loading state while work history is requested', async () => {
    window.history.replaceState({}, '', '/?mockDelay=50');
    await renderSignedIn(<WorkTrendsPanel />);
    expect(screen.getByRole('status', { name: 'Loading work history' })).toBeInTheDocument();
    expect(await screen.findByRole('slider')).toBeInTheDocument();
  });
  it('can recover from a failed history request without hiding due counts', async () => {
    window.history.replaceState({}, '', '/?mockDelay=0&mockFail=trends');
    await renderSignedIn(<WorkTrendsPanel />);
    expect(
      await screen.findByText(
        "Couldn't load your work history. Check your connection and try again.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/due today/)).toHaveTextContent('1 due today');
    window.history.replaceState({}, '', '/?mockDelay=0');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('slider')).toBeInTheDocument();
  });
});
