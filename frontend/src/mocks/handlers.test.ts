import { describe, expect, it } from 'vitest';
import { login, requestReset, confirmReset, acceptInvitation } from '../features/auth/api';
import { api, setAccessToken } from '../lib/apiClient';
import { assignedFor, projectsFor, users } from './data';

describe('Mock API contract', () => {
  for (const user of users)
    it(`signs in ${user.id} with the right memberships and assignments`, async () => {
      const result = await login(user.email, 'Retrievers2026');
      setAccessToken(result.access_token);
      expect(result.user).toEqual(user);
      expect(await api('/projects')).toEqual(
        projectsFor(user.id).map((project) =>
          expect.objectContaining({
            id: project.id,
            my_role: project.my_role,
            counts: project.counts,
          }),
        ),
      );
      expect(await api('/me/punch-items?status=open,in_progress')).toEqual(assignedFor(user.id));
    });
  it('always locks the locked seed and refuses the inactive seed', async () => {
    await expect(login('locked@umbc.test', 'Retrievers2026')).rejects.toMatchObject({
      status: 423,
      retryAfterSeconds: 900,
    });
    await expect(login('inactive@umbc.test', 'Retrievers2026')).rejects.toMatchObject({
      status: 403,
      code: 'account_deactivated',
    });
  });
  it('locks after the fifth failed attempt', async () => {
    for (let count = 0; count < 4; count++)
      await expect(login(users[0].email, 'wrong')).rejects.toMatchObject({ status: 401 });
    await expect(login(users[0].email, 'wrong')).rejects.toMatchObject({ status: 423 });
    await expect(login(users[0].email, 'Retrievers2026')).rejects.toMatchObject({ status: 423 });
  });
  it('does not reveal unknown accounts and consumes reset links once', async () => {
    await expect(requestReset('unknown@umbc.test')).resolves.toBeUndefined();
    await expect(confirmReset('expired-reset', 'Newpassword2026')).rejects.toMatchObject({
      status: 410,
    });
    await expect(confirmReset('valid-reset', 'Newpassword2026')).resolves.toBeUndefined();
    await expect(confirmReset('valid-reset', 'Newpassword2026')).rejects.toMatchObject({
      status: 400,
    });
    await expect(login(users[0].email, 'Newpassword2026')).resolves.toHaveProperty(
      'user.id',
      'dana',
    );
  });
  it('accepts the invitation as Marcus and rejects expired links', async () => {
    await expect(acceptInvitation('expired-invite', 'Newpassword2026')).rejects.toMatchObject({
      status: 410,
    });
    await expect(acceptInvitation('valid-invite', 'Newpassword2026')).resolves.toHaveProperty(
      'user.id',
      'marcus',
    );
    await expect(acceptInvitation('valid-invite', 'Newpassword2026')).rejects.toMatchObject({
      status: 400,
    });
  });
});
