import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import { renderSignedIn } from '../../test/render';
import { DashboardPage } from './DashboardPage';
import { RecentActivity } from './RecentActivity';

describe('Recent activity', () => {
  it('lists the latest item changes across my projects, newest first, linking to each item', async () => {
    await renderSignedIn(<DashboardPage />);
    const section = (await screen.findByRole('heading', { name: 'Recent Activity' })).closest(
      'section',
    )!;
    const links = within(section).getAllByRole('link');
    expect(links).toHaveLength(8);
    // Newest first: the last seeded item is Marcus's #19 in the Kuhn Library project.
    expect(links[0]).toHaveAccessibleName(
      /^Priya Shah created #19 Missing access panel screws and assigned it to Marcus Lee, Kuhn Library study room refresh, /,
    );
    expect(links[0]).toHaveAttribute('href', '/projects/P2/items/i19');
    expect(within(section).getByText('Latest changes across your projects')).toBeInTheDocument();
  });
  it('shows only the Collaborator’s own items', async () => {
    await renderSignedIn(<DashboardPage />, 'marcus');
    const section = (await screen.findByRole('heading', { name: 'Recent Activity' })).closest(
      'section',
    )!;
    const links = within(section).getAllByRole('link');
    expect(links).toHaveLength(3);
    for (const link of links) expect(link).toHaveAccessibleName(/assigned it to Marcus Lee/);
  });
  it('has an empty state', async () => {
    await renderSignedIn(<RecentActivity entries={[]} />);
    expect(screen.getByText('No changes in your projects yet.')).toBeInTheDocument();
  });
});
