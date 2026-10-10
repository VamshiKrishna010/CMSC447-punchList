import { describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AppRoutes } from '../../app/router';
import { renderWithAuth } from '../../test/render';

async function fill(email: string, password = 'Retrievers2026') {
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText('Email'), email);
  await user.type(screen.getByLabelText('Password', { exact: true }), password);
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
}
describe('Sign in', () => {
  it('shows both required errors', async () => {
    renderWithAuth(<AppRoutes />);
    await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(screen.getByText('Enter your email address.')).toBeInTheDocument();
    expect(screen.getByText('Enter your password.')).toBeInTheDocument();
  });
  it('keeps email and clears password on 401', async () => {
    renderWithAuth(<AppRoutes />);
    await fill('wrong@umbc.test');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Email or password is incorrect. Check both and try again.',
    );
    expect(screen.getByLabelText('Email')).toHaveValue('wrong@umbc.test');
    expect(screen.getByLabelText('Password', { exact: true })).toHaveValue('');
    expect(screen.getByRole('alert')).toHaveFocus();
  });
  it('shows the lockout minute count', async () => {
    renderWithAuth(<AppRoutes />);
    await fill('locked@umbc.test');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Try again in 15 minutes, or reset your password.',
    );
  });
  it('shows the deactivated copy', async () => {
    renderWithAuth(<AppRoutes />);
    await fill('inactive@umbc.test');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This account is turned off. Ask your project Admin to turn it back on.',
    );
  });
  it('redirects to a local next path', async () => {
    renderWithAuth(<AppRoutes />, '/login?next=/my-items');
    await fill('dana.whitfield@umbc.test');
    expect(await screen.findByRole('heading', { level: 1, name: 'My items' })).toBeInTheDocument();
  });
  it('ignores protocol-relative next', async () => {
    renderWithAuth(<AppRoutes />, '/login?next=//evil.example');
    await fill('dana.whitfield@umbc.test');
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
        '5 items need you. 2 are overdue.',
      ),
    );
  });
});
