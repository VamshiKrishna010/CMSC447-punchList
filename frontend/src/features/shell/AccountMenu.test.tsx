import { expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AppRoutes } from '../../app/router';
import { renderWithAuth } from '../../test/render';

it('signs out from a placeholder and keeps the signed-out banner', async () => {
  renderWithAuth(<AppRoutes />, '/login?next=/my-items');
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText('Email'), 'dana.whitfield@umbc.test');
  await user.type(screen.getByLabelText('Password', { exact: true }), 'Retrievers2026');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
  await screen.findByRole('heading', { level: 1, name: 'My Assignments' });
  await user.click(screen.getByRole('button', { name: 'Account menu for Dana Whitfield' }));
  await user.click(screen.getByRole('menuitem', { name: 'Sign out' }));
  expect(await screen.findByText('You signed out.')).toBeInTheDocument();
});
