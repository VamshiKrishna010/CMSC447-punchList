import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderSignedIn, renderWithAuth } from '../../test/render';
import { SettingsPage } from './SettingsPage';
import { AppearanceProvider } from './AppearanceContext';
import { AppRoutes } from '../../app/router';

beforeEach(() => localStorage.clear());
afterEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  vi.restoreAllMocks();
});

async function openSettings() {
  return renderSignedIn(
    <AppearanceProvider>
      <SettingsPage />
    </AppearanceProvider>,
  );
}

describe('Settings', () => {
  it('loads the authenticated profile and validates drafts without claiming to save', async () => {
    await openSettings();
    const user = userEvent.setup();
    expect(screen.getByRole('textbox', { name: 'Full name' })).toHaveValue('Dana Whitfield');
    expect(screen.getByRole('textbox', { name: 'Email address' })).toHaveValue(
      'dana.whitfield@umbc.test',
    );
    expect(screen.getByRole('textbox', { name: 'Email address' })).toHaveAttribute('readonly');
    await user.clear(screen.getByRole('textbox', { name: 'Full name' }));
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));
    expect(screen.getByText('Enter your full name.')).toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: 'Full name' }), 'Dana Updated');
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Your changes have not been saved.');
  });
  it('rejects unsupported profile pictures', async () => {
    await openSettings();
    const user = userEvent.setup({ applyAccept: false });
    await user.upload(
      screen.getByLabelText('Upload photo'),
      new File(['text'], 'notes.txt', { type: 'text/plain' }),
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Choose a PNG, JPEG, or WebP image up to 5 MB.',
    );
  });
  it('validates password confirmation and clears secrets after an unsupported submission', async () => {
    await openSettings();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Security' }));
    await user.type(screen.getByLabelText('Current Password', { exact: true }), 'Retrievers2026');
    await user.type(
      screen.getByLabelText('New Password', { exact: true }),
      'Different2026password',
    );
    await user.type(
      screen.getByLabelText('Confirm New Password', { exact: true }),
      'Mismatch2026password',
    );
    await user.click(screen.getByRole('button', { name: 'Change Password' }));
    expect(
      screen.getByText("Passwords don't match. Type the same password in both fields."),
    ).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Confirm New Password', { exact: true }));
    await user.type(
      screen.getByLabelText('Confirm New Password', { exact: true }),
      'Different2026password',
    );
    await user.click(screen.getByRole('button', { name: 'Change Password' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Your password has not changed.');
    expect(screen.getByLabelText('Current Password', { exact: true })).toHaveValue('');
    expect(screen.getByLabelText('New Password', { exact: true })).toHaveValue('');
    expect(localStorage.length).toBe(0);
    expect(JSON.stringify(sessionStorage)).not.toContain('Different2026password');
  });
  it('keeps notification switches temporary while switching sections', async () => {
    await openSettings();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Notifications' }));
    const toggle = screen.getByRole('switch', { name: 'New Punch Item Assignments' });
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    await user.click(screen.getByRole('button', { name: 'My Profile' }));
    await user.click(screen.getByRole('button', { name: 'Notifications' }));
    expect(screen.getByRole('switch', { name: 'New Punch Item Assignments' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    expect(screen.getByText(/Temporary preferences only/)).toBeInTheDocument();
    expect(localStorage.length).toBe(0);
  });
  it('applies a dark theme, remembers it, and follows system changes', async () => {
    let listener: (() => void) | undefined;
    const media = {
      matches: false,
      media: '(prefers-color-scheme: dark)',
      addEventListener: (_event: string, callback: () => void) => {
        listener = callback;
      },
      removeEventListener: vi.fn(),
    };
    vi.spyOn(window, 'matchMedia').mockReturnValue(media as unknown as MediaQueryList);
    await openSettings();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Appearance' }));
    await user.click(screen.getByRole('radio', { name: /Dark Mode/ }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('punchlist-appearance')).toBe('dark');
    await user.click(screen.getByRole('radio', { name: /System Default/ }));
    expect(document.documentElement.dataset.theme).toBe('light');
    media.matches = true;
    listener?.();
    expect(document.documentElement.dataset.theme).toBe('dark');
  });
  it('handles unavailable browser storage without losing the theme selection', async () => {
    await openSettings();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Unavailable');
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Appearance' }));
    await user.click(screen.getByRole('radio', { name: /Dark Mode/ }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(screen.getByRole('status')).toHaveTextContent('Browser storage is unavailable');
  });
  it('logs out through the existing authentication flow', async () => {
    renderWithAuth(
      <AppearanceProvider>
        <AppRoutes />
      </AppearanceProvider>,
      '/login?next=/account',
    );
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Email', { exact: true }), 'dana.whitfield@umbc.test');
    await user.type(screen.getByLabelText('Password', { exact: true }), 'Retrievers2026');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('heading', { level: 1, name: 'Settings' });
    await user.click(screen.getByRole('button', { name: 'Security' }));
    await user.click(screen.getByRole('button', { name: 'Log Out' }));
    expect(await screen.findByText('You signed out.')).toBeInTheDocument();
  });
});
