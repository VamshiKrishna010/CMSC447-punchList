import { api } from '../../lib/apiClient';
import { loginResponseSchema, userSchema } from './schemas';

export const login = (email: string, password: string) =>
  api(
    '/auth/login',
    { method: 'POST', body: JSON.stringify({ email, password }) },
    loginResponseSchema,
  );
export const getMe = () => api('/me', {}, userSchema);
export const logout = () => api<void>('/auth/logout', { method: 'POST' });
export const requestReset = (email: string) =>
  api<void>('/auth/password-reset', { method: 'POST', body: JSON.stringify({ email }) });
export const confirmReset = (token: string, new_password: string) =>
  api<void>('/auth/password-reset/confirm', {
    method: 'POST',
    body: JSON.stringify({ token, new_password }),
  });
export const acceptInvitation = (token: string, password: string) =>
  api(
    '/auth/invitations/accept',
    { method: 'POST', body: JSON.stringify({ token, password }) },
    loginResponseSchema,
  );
