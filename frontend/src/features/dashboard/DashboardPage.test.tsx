import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { renderSignedIn } from '../../test/render';
import { DashboardPage } from './DashboardPage';

describe('Dashboard permissions', () => {
  it('shows New project for Dana', async () => {
    await renderSignedIn(<DashboardPage />);
    expect(
      await screen.findByRole('heading', { level: 1, name: '5 items need you. 2 are overdue.' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'New project' })).toBeInTheDocument();
  });
  it('hides New project for Marcus', async () => {
    await renderSignedIn(<DashboardPage />, 'marcus');
    expect(
      await screen.findByRole('heading', { level: 1, name: '3 items need you. 1 is overdue.' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'New project' })).not.toBeInTheDocument();
  });
});
