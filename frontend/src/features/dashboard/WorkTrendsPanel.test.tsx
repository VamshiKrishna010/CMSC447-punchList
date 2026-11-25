import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderSignedIn } from '../../test/render';
import { trendsFor } from '../../mocks/workTrends';
import { dashboardFor } from '../../mocks/dashboard';
import { WorkTrendsPanel } from './WorkTrendsPanel';
import { DashboardPage } from './DashboardPage';

const summary = () => dashboardFor('dana').summary;

describe('Work trends panel', () => {
  it('shows added, still open, and completed series from the dashboard data', async () => {
    await renderSignedIn(<DashboardPage />);
    const slider = await screen.findByRole('slider', { name: 'Inspect work history' });
    expect(slider).toHaveAttribute(
      'aria-valuetext',
      expect.stringContaining('1 added, 5 still open, 0 completed'),
    );
    for (const label of ['Added', 'Still open', 'Completed'])
      expect(screen.getByText(label, { exact: true })).toBeInTheDocument();
    const panel = screen.getByRole('heading', { name: 'Work over time' }).closest('section')!;
    expect(within(panel).getByText(/added,/)).toHaveTextContent(
      '8 added, 5 completed in 14 days. 5 still open.',
    );
    expect(panel).toHaveTextContent('1 due soon');
    expect(panel).toHaveTextContent('3 overdue');
  });
  it('supports arrow keys, Home, End, and previous/next day controls', async () => {
    const user = userEvent.setup();
    await renderSignedIn(<WorkTrendsPanel points={trendsFor('dana')} summary={summary()} />);
    const slider = screen.getByRole('slider', { name: 'Inspect work history' });
    slider.focus();
    await user.keyboard('{ArrowLeft}');
    expect(slider).toHaveAttribute('aria-valuenow', '12');
    const previous = trendsFor('dana')[12];
    expect(slider).toHaveAttribute(
      'aria-valuetext',
      expect.stringContaining(
        `${previous.added} added, ${previous.open} still open, ${previous.completed} completed`,
      ),
    );
    await user.keyboard('{Home}{ArrowLeft}');
    expect(slider).toHaveAttribute('aria-valuenow', '0');
    expect(screen.getByRole('button', { name: 'Previous chart day' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await user.click(screen.getByRole('button', { name: 'Next chart day' }));
    expect(slider).toHaveAttribute('aria-valuenow', '1');
    slider.focus();
    await user.keyboard('{End}{ArrowRight}');
    expect(slider).toHaveAttribute('aria-valuenow', '13');
  });
  it('shows a helpful empty state when there is no work history', async () => {
    await renderSignedIn(
      <WorkTrendsPanel
        points={trendsFor('dana').map((point) => ({ ...point, added: 0, open: 0, completed: 0 }))}
        summary={summary()}
      />,
    );
    expect(screen.getByText('No work activity yet')).toBeInTheDocument();
    expect(screen.queryByRole('slider')).not.toBeInTheDocument();
  });
});
