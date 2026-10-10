import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '../../test/setup';
import { renderSignedIn } from '../../test/render';
import { AssignedPanel } from './AssignedPanel';

describe('Assigned items', () => {
  it('sorts overdue first, shows stripes and filters counts', async () => {
    await renderSignedIn(<AssignedPanel />);
    await screen.findByText('Leaking sink trap under lab sink');
    const links = screen.getAllByRole('link', { name: /^Item/ });
    expect(links[0]).toHaveAccessibleName(/^Item 14/);
    expect(links[1]).toHaveAccessibleName(/^Item 22/);
    expect(links[0].querySelector('.hazard')).toBeInTheDocument();
    expect(links[2].querySelector('.hazard')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Overdue 2' }));
    expect(screen.getAllByRole('link', { name: /^Item/ })).toHaveLength(2);
    expect(sessionStorage.getItem('punchlist-assigned-filter')).toBe('overdue');
    await userEvent.click(screen.getByRole('button', { name: 'Open 3' }));
    expect(screen.getAllByRole('link', { name: /^Item/ })).toHaveLength(3);
    expect(screen.queryByText('Carpet seam lifting at study room door')).not.toBeInTheDocument();
  });
  it('shows the specified empty state when no items are assigned', async () => {
    server.use(http.get('*/me/punch-items', () => HttpResponse.json([])));
    await renderSignedIn(<AssignedPanel />);
    expect(await screen.findByText('Nothing assigned to you')).toBeInTheDocument();
    expect(
      screen.getByText("Items you're responsible for, across all your projects, show up here."),
    ).toBeInTheDocument();
  });
});
