import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { renderSignedIn } from '../../test/render';
import { dashboardFor } from '../../mocks/dashboard';
import { cardLinks } from '../dashboard/api';
import { AllItemsPage } from './AllItemsPage';

const countText = (n: number) => `${n} ${n === 1 ? 'item' : 'items'}`;

describe('All items page', () => {
  it.each(['dana', 'marcus'])(
    'shows the same count as each dashboard card it is linked from (%s)',
    async (userId) => {
      const { summary } = dashboardFor(userId);
      const links = cardLinks(summary);
      for (const key of ['open', 'assigned_to_me', 'overdue', 'due_soon'] as const) {
        const view = await renderSignedIn(<AllItemsPage />, userId, links[key]);
        expect(
          await screen.findByText(summary[key] ? countText(summary[key]) : 'No items match'),
        ).toBeInTheDocument();
        view.unmount();
      }
    },
    20_000,
  );
  it('reads filters from the URL and links each row to its item', async () => {
    await renderSignedIn(<AllItemsPage />, 'dana', '/items?overdue=true');
    expect(await screen.findByText('3 items')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Overdue only' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Assigned to me' })).not.toBeChecked();
    const rows = screen.getAllByRole('link', { name: /^Item / });
    expect(rows.map((row) => row.getAttribute('href'))).toEqual([
      '/projects/P1/items/i14',
      '/projects/P1/items/i9',
      '/projects/P2/items/i22',
    ]);
    expect(screen.getByText(/Kuhn Library study room refresh · Library 312/)).toBeInTheDocument();
  });
  it('shows an empty state when nothing matches', async () => {
    await renderSignedIn(<AllItemsPage />, 'nora', '/items?status=open,in_progress');
    expect(await screen.findByText('No items match')).toBeInTheDocument();
  });
});
