import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import { renderSignedIn } from '../../test/render';
import { DashboardPage } from './DashboardPage';
import { AttentionPanel } from './AttentionPanel';

describe('Overdue and due soon panel', () => {
  it('lists my items first, most overdue first, then other people’s', async () => {
    await renderSignedIn(<DashboardPage />);
    const panel = (await screen.findByRole('heading', { name: /Overdue and due soon/ })).closest(
      'section',
    )!;
    expect(within(panel).getByRole('heading')).toHaveTextContent('Overdue and due soon 4');
    const rows = within(panel).getAllByRole('link', { name: /^Item / });
    expect(rows.map((row) => row.getAttribute('aria-label')?.split(',')[0])).toEqual([
      'Item 14',
      'Item 22',
      'Item 7',
      'Item 9',
    ]);
    expect(rows[0]).toHaveAccessibleName(/assigned to you$/);
    expect(rows[3]).toHaveAccessibleName(/assigned to Marcus Lee$/);
    expect(within(panel).getAllByText('Yours')).toHaveLength(3);
    expect(rows[0]).toHaveAttribute('href', '/projects/P1/items/i14');
    expect(within(rows[0]).getByText('Overdue by 3 days')).toBeInTheDocument();
  });
  it('shows an empty state when nothing is overdue or due soon', async () => {
    await renderSignedIn(<AttentionPanel items={[]} total={0} />);
    expect(screen.getByText('Nothing overdue or due soon')).toBeInTheDocument();
  });
});
