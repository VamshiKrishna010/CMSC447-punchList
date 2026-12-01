import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '../../test/setup';
import { renderSignedIn } from '../../test/render';
import { dashboardFor } from '../../mocks/dashboard';
import { DASHBOARD_REFRESH_MS } from './api';
import { DashboardPage } from './DashboardPage';

const card = (label: string) =>
  screen.getByText(label, { selector: 'span' }).closest('a') as HTMLAnchorElement;

describe('Dashboard', () => {
  it('shows live summary cards that open the matching item list', async () => {
    await renderSignedIn(<DashboardPage />);
    expect(await screen.findByText('5 items need you. 2 are overdue.')).toBeInTheDocument();
    const { week_start } = dashboardFor('dana').summary;
    const expected = [
      ['Projects', '4', '/projects'],
      ['Open items', '8', '/items?status=open,in_progress'],
      ['Assigned to me', '5', '/items?assignee=me&status=open,in_progress'],
      ['Overdue', '3', '/items?overdue=true'],
      ['Due soon', '1', '/items?due=soon'],
      ['Completed this week', '0', `/items?status=completed&completed_from=${week_start}`],
    ];
    for (const [label, value, href] of expected) {
      const link = card(label);
      expect(within(link).getByText(value)).toBeInTheDocument();
      expect(link).toHaveAttribute('href', href);
    }
    expect(screen.getByText('Active projects you belong to, plus 1 archived')).toBeInTheDocument();
    expect(screen.queryByText(/Pending Review/i)).not.toBeInTheDocument();
    expect(screen.queryByText('—')).not.toBeInTheDocument();
  });

  it('shows New project for Dana', async () => {
    await renderSignedIn(<DashboardPage />);
    expect(await screen.findByRole('link', { name: 'New project' })).toBeInTheDocument();
  });

  it('scopes a Collaborator to their own items and hides New project', async () => {
    await renderSignedIn(<DashboardPage />, 'marcus');
    expect(await screen.findByText('3 items need you. 1 is overdue.')).toBeInTheDocument();
    expect(within(card('Open items')).getByText('3')).toBeInTheDocument();
    expect(within(card('Overdue')).getByText('1')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'New project' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Leaking sink trap/)).not.toBeInTheDocument();
  });

  it('shows a real empty state for a user with no projects', async () => {
    await renderSignedIn(<DashboardPage />, 'nora');
    expect(await screen.findByText("You're not on any projects yet")).toBeInTheDocument();
    expect(
      screen.getByText(
        'When a project Admin adds you to a project, its items and activity show up here.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('Open items')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Work over time' })).not.toBeInTheDocument();
    expect(screen.getByText('Nothing is assigned to you right now.')).toBeInTheDocument();
  });

  it('shows a loading state, then an error with retry when the first load fails', async () => {
    window.history.replaceState({}, '', '/?mockDelay=0&mockFail=dashboard');
    await renderSignedIn(<DashboardPage />);
    expect(screen.getByRole('status', { name: 'Loading dashboard' })).toBeInTheDocument();
    expect(
      await screen.findByText("Couldn't load your dashboard. Check your connection and try again."),
    ).toBeInTheDocument();
    window.history.replaceState({}, '', '/?mockDelay=0');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('5 items need you. 2 are overdue.')).toBeInTheDocument();
  });

  it('refreshes in the background without flicker and updates the numbers', async () => {
    const { client } = await renderSignedIn(<DashboardPage />);
    await screen.findByText('5 items need you. 2 are overdue.');
    const live = dashboardFor('dana');
    server.use(
      http.get('*/me/dashboard', () =>
        HttpResponse.json({ ...live, summary: { ...live.summary, overdue: 7 } }),
      ),
    );
    const refetch = client.refetchQueries({ queryKey: ['dashboard'] });
    expect(screen.queryByRole('status', { name: 'Loading dashboard' })).not.toBeInTheDocument();
    expect(within(card('Overdue')).getByText('3')).toBeInTheDocument();
    await refetch;
    await waitFor(() => expect(within(card('Overdue')).getByText('7')).toBeInTheDocument());
  });

  it('keeps the last data on screen when a refresh fails', async () => {
    const { client } = await renderSignedIn(<DashboardPage />);
    await screen.findByText('5 items need you. 2 are overdue.');
    server.use(http.get('*/me/dashboard', () => HttpResponse.json({}, { status: 500 })));
    await client.refetchQueries({ queryKey: ['dashboard'] });
    expect(
      await screen.findByText('Couldn’t refresh. Showing the last update.'),
    ).toBeInTheDocument();
    expect(within(card('Overdue')).getByText('3')).toBeInTheDocument();
  });

  it('polls about every 5 seconds while visible and refetches on focus', async () => {
    const { client } = await renderSignedIn(<DashboardPage />);
    await screen.findByText('5 items need you. 2 are overdue.');
    const query = client.getQueryCache().find({ queryKey: ['dashboard', 'dana'] })!;
    const options = query.options as {
      refetchInterval: (q: unknown) => number | false;
      refetchOnWindowFocus: boolean;
    };
    expect(DASHBOARD_REFRESH_MS).toBe(5_000);
    expect(options.refetchInterval(query)).toBe(5_000);
    expect(options.refetchOnWindowFocus).toBe(true);
  });
});
