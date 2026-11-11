import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AppRoutes } from '../../app/router';
import { renderWithAuth } from '../../test/render';

describe('New password', () => {
  it('updates rules live and blocks weak or mismatched passwords', async () => {
    renderWithAuth(<AppRoutes />, '/reset-password?token=valid-reset');
    const user = userEvent.setup();
    const password = await screen.findByLabelText('New password', { exact: true });
    expect(
      within(screen.getByRole('list', { name: 'Password requirements' })).getAllByText('Not met:'),
    ).toHaveLength(3);
    await user.type(password, 'abc');
    expect(
      within(screen.getByRole('list', { name: 'Password requirements' })).getAllByText('Met:'),
    ).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Save new password' }));
    expect(
      screen.getByText('Use at least 12 characters, with a letter and a number.'),
    ).toBeInTheDocument();
    await user.clear(password);
    await user.type(password, 'Newpassword2026');
    expect(
      within(screen.getByRole('list', { name: 'Password requirements' })).getAllByText('Met:'),
    ).toHaveLength(3);
    await user.type(screen.getByLabelText('Confirm new password', { exact: true }), 'wrong');
    await user.click(screen.getByRole('button', { name: 'Save new password' }));
    expect(
      screen.getByText("Passwords don't match. Type the same password in both fields."),
    ).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Confirm new password', { exact: true }));
    await user.type(
      screen.getByLabelText('Confirm new password', { exact: true }),
      'Newpassword2026',
    );
    await user.click(screen.getByRole('button', { name: 'Save new password' }));
    expect(
      await screen.findByText('Password saved. Sign in with your new password.'),
    ).toBeInTheDocument();
  });
  it('handles a missing reset token', async () => {
    renderWithAuth(<AppRoutes />, '/reset-password');
    expect(
      await screen.findByText('This reset link has expired or was already used.'),
    ).toBeInTheDocument();
  });
});
