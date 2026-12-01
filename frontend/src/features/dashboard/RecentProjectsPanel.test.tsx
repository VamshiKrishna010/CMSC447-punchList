import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import { renderSignedIn } from '../../test/render';
import { DashboardPage } from './DashboardPage';
import { rememberProject } from './recentProjects';

const projectsSection = async () =>
  (await screen.findByRole('heading', { name: /Recent Projects/ })).closest('section')!;

describe('Recent projects', () => {
  it('shows real open and overdue counts per project, recent visits first', async () => {
    rememberProject('dana', 'P2');
    await renderSignedIn(<DashboardPage />);
    const tiles = within(await projectsSection()).getAllByRole('link', { name: /Your role/ });
    expect(tiles).toHaveLength(3);
    expect(tiles[0]).toHaveAccessibleName(
      /^Kuhn Library study room refresh.*1 open, 2 in progress, 1 overdue\. 0 of 3 completed\.$/,
    );
    expect(tiles[1]).toHaveAccessibleName(
      /^ENG first floor lab renovation.*3 open, 1 in progress, 2 overdue\. 0 of 4 completed\.$/,
    );
  });
  it('limits a Collaborator’s counts to their own items and leaves out archived projects', async () => {
    await renderSignedIn(<DashboardPage />, 'marcus');
    const section = await projectsSection();
    expect(within(section).getAllByRole('link', { name: /Your role/ })).toHaveLength(2);
    expect(
      within(section).getByRole('link', { name: /^ENG first floor lab renovation/ }),
    ).toHaveAccessibleName(/1 open, 0 in progress, 1 overdue\. 0 of 1 completed\.$/);
    expect(within(section).queryByText(/RAC locker room/)).not.toBeInTheDocument();
  });
});
