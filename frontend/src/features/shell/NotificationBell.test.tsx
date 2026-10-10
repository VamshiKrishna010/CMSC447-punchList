import { describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { renderSignedIn } from '../../test/render';
import { server } from '../../test/setup';
import { NotificationBell } from './NotificationBell';

describe('Notifications', () => {
  it('shows unread count and marks clicked notification read', async () => {
    await renderSignedIn(<NotificationBell />);
    const bell = await screen.findByRole('button', { name: 'Notifications, 3 unread' });
    expect(bell).toHaveTextContent('3');
    await userEvent.click(bell);
    await userEvent.click(await screen.findByRole('button', { name: /#14 Leaking sink trap/ }));
    expect(
      await screen.findByRole('button', { name: 'Notifications, 2 unread' }),
    ).toBeInTheDocument();
  });
  it('caps the visible badge at 9+', async () => {
    server.use(
      http.get('/api/notifications', () => HttpResponse.json({ items: [], unread_count: 12 })),
    );
    await renderSignedIn(<NotificationBell />);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Notifications, 12 unread' })).toHaveTextContent(
        '9+',
      ),
    );
  });
});
