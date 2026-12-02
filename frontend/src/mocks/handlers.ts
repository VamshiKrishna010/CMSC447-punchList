import { delay, http, HttpResponse } from 'msw';
import { z } from 'zod';
import {
  emailSchema,
  loginResponseSchema,
  loginSchema,
  passwordSchema,
  userSchema,
} from '../features/auth/schemas';
import { assignedSchema, projectSchema } from '../features/dashboard/api';
import { notificationsSchema } from '../features/shell/api';
import { notificationsFor, projectsFor, users } from './data';
import type { AppNotification } from '../lib/types';
import { workTrendsSchema } from '../features/dashboard/workTrends';
import { workTrendsFor } from './workTrends';
import { getMockItems, itemHandlers, resetItemState } from './items';
import { drawingHandlers, resetDrawingState } from './drawings';
import { projectHandlers } from './projects';
import { resetProjectState } from './projectStore';

const base = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/$/, '');
const path = (route: string) => `${base}${route}`;
let memorySession: string | null = null;
const failures = new Map<string, { attempts: number; lockedUntil: number }>();
const usedTokens = new Set<string>();
const passwords = new Map<string, string>();
const notifications = new Map<string, AppNotification[]>();
function session(userId?: string | null) {
  try {
    if (userId !== undefined) {
      memorySession = userId;
      if (userId) sessionStorage.setItem('punchlist-mock-session', userId);
      else sessionStorage.removeItem('punchlist-mock-session');
    }
    return sessionStorage.getItem('punchlist-mock-session');
  } catch {
    if (userId !== undefined) memorySession = userId;
    return memorySession;
  }
}
export function resetMockState() {
  resetProjectState();
  session(null);
  failures.clear();
  usedTokens.clear();
  passwords.clear();
  notifications.clear();
  resetItemState();
  resetDrawingState();
}
const error = (status: number, code: string, extra = {}) =>
  HttpResponse.json({ detail: { code, message: code, ...extra } }, { status });
const payload = (user: (typeof users)[number]) =>
  loginResponseSchema.parse({ access_token: `mock-access-${user.id}`, expires_in: 900, user });
function currentUser(request: Request) {
  return users.find(
    (user) =>
      user.id === session() &&
      request.headers.get('Authorization') === `Bearer mock-access-${user.id}`,
  );
}
async function pause(name?: string) {
  const switches = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '');
  const duration = Number(switches.get('mockDelay') ?? 400);
  await delay(Number.isFinite(duration) ? Math.max(0, Math.min(30_000, duration)) : 400);
  return name && switches.get('mockFail') === name ? error(500, 'mock_failure') : null;
}
function userNotifications(userId: string) {
  if (!notifications.has(userId)) notifications.set(userId, notificationsFor(userId));
  return notifications.get(userId)!;
}

export const handlers = [
  http.post(path('/auth/login'), async ({ request }) => {
    const fail = await pause('login');
    if (fail) return fail;
    const parsed = loginSchema.safeParse(await request.json());
    if (!parsed.success) return error(422, 'validation');
    const { email: originalEmail, password } = parsed.data;
    const email = originalEmail.toLowerCase();
    if (email === 'locked@umbc.test')
      return error(423, 'account_locked', { retry_after_seconds: 900 });
    if (email === 'inactive@umbc.test') return error(403, 'account_deactivated');
    const previous = failures.get(email) ?? { attempts: 0, lockedUntil: 0 };
    if (previous.lockedUntil > Date.now())
      return error(423, 'account_locked', {
        retry_after_seconds: Math.ceil((previous.lockedUntil - Date.now()) / 1000),
      });
    if (previous.lockedUntil && previous.lockedUntil <= Date.now()) previous.attempts = 0;
    const user = users.find((candidate) => candidate.email === email);
    if (!user || password !== (passwords.get(user.id) ?? 'Retrievers2026')) {
      previous.attempts += 1;
      if (previous.attempts >= 5) previous.lockedUntil = Date.now() + 900_000;
      failures.set(email, previous);
      return previous.attempts >= 5
        ? error(423, 'account_locked', { retry_after_seconds: 900 })
        : error(401, 'invalid_credentials');
    }
    failures.delete(email);
    session(user.id);
    return HttpResponse.json(payload(user));
  }),
  http.post(path('/auth/refresh'), async () => {
    await pause();
    const user = users.find((candidate) => candidate.id === session());
    return user
      ? HttpResponse.json({ access_token: `mock-access-${user.id}`, expires_in: 900 })
      : error(401, 'refresh_invalid');
  }),
  http.post(path('/auth/logout'), async () => {
    await pause();
    session(null);
    return new HttpResponse(null, { status: 204 });
  }),
  http.get(path('/me'), async ({ request }) => {
    await pause();
    const user = currentUser(request);
    return user ? HttpResponse.json(userSchema.parse(user)) : error(401, 'unauthorized');
  }),
  http.post(path('/auth/password-reset'), async ({ request }) => {
    await pause();
    const parsed = z.object({ email: emailSchema }).safeParse(await request.json());
    return parsed.success ? new HttpResponse(null, { status: 202 }) : error(422, 'validation');
  }),
  http.post(path('/auth/password-reset/confirm'), async ({ request }) => {
    await pause();
    const parsed = z
      .object({ token: z.string(), new_password: passwordSchema })
      .safeParse(await request.json());
    if (!parsed.success) return error(422, 'password_policy');
    if (parsed.data.token === 'expired-reset') return error(410, 'reset_token_expired');
    if (parsed.data.token !== 'valid-reset' || usedTokens.has(parsed.data.token))
      return error(400, 'token_invalid');
    usedTokens.add(parsed.data.token);
    passwords.set('dana', parsed.data.new_password);
    session(null);
    return new HttpResponse(null, { status: 204 });
  }),
  http.post(path('/auth/invitations/accept'), async ({ request }) => {
    await pause();
    const parsed = z
      .object({ token: z.string(), password: passwordSchema })
      .safeParse(await request.json());
    if (!parsed.success) return error(422, 'password_policy');
    if (parsed.data.token === 'expired-invite') return error(410, 'invitation_expired');
    if (parsed.data.token !== 'valid-invite' || usedTokens.has(parsed.data.token))
      return error(400, 'token_invalid');
    usedTokens.add(parsed.data.token);
    passwords.set('marcus', parsed.data.password);
    session('marcus');
    return HttpResponse.json(payload(users.find((user) => user.id === 'marcus')!));
  }),
  http.get(path('/projects'), async ({ request }) => {
    const fail = await pause('projects');
    if (fail) return fail;
    const user = currentUser(request);
    return user
      ? HttpResponse.json(z.array(projectSchema).parse(projectsFor(user.id)))
      : error(401, 'unauthorized');
  }),
  http.get(path('/me/punch-items'), async ({ request }) => {
    const fail = await pause('assigned');
    if (fail) return fail;
    const user = currentUser(request);
    if (!user) return error(401, 'unauthorized');
    const statuses = new URL(request.url).searchParams.get('status')?.split(',');
    return HttpResponse.json(
      z.array(assignedSchema).parse(
        getMockItems()
          .filter(
            (item) =>
              item.assignee_id === user.id &&
              !item.is_voided &&
              (!statuses || statuses.includes(item.status)),
          )
          .flatMap((item) => {
            const project = projectsFor(user.id).find((entry) => entry.id === item.project_id);
            return project ? [{ ...item, project_name: project.name }] : [];
          }),
      ),
    );
  }),
  http.get(path('/me/work-trends'), async ({ request }) => {
    const fail = await pause('trends');
    if (fail) return fail;
    const user = currentUser(request);
    if (!user) return error(401, 'unauthorized');
    if (new URL(request.url).searchParams.get('days') !== '14') return error(422, 'validation');
    return HttpResponse.json(workTrendsSchema.parse(workTrendsFor(user.id)));
  }),
  http.get(path('/notifications'), async ({ request }) => {
    const fail = await pause('notifications');
    if (fail) return fail;
    const user = currentUser(request);
    if (!user) return error(401, 'unauthorized');
    const all = userNotifications(user.id);
    const limit = Number(new URL(request.url).searchParams.get('limit') ?? 20);
    return HttpResponse.json(
      notificationsSchema.parse({
        items: all.slice(0, limit),
        unread_count: all.filter((item) => !item.is_read).length,
      }),
    );
  }),
  http.patch(path('/notifications/:id'), async ({ request, params }) => {
    await pause();
    const user = currentUser(request);
    if (!user) return error(401, 'unauthorized');
    const item = userNotifications(user.id).find((candidate) => candidate.id === params.id);
    if (!item) return error(404, 'not_found');
    const parsed = z.object({ is_read: z.literal(true) }).safeParse(await request.json());
    if (!parsed.success) return error(422, 'validation');
    item.is_read = true;
    return new HttpResponse(null, { status: 204 });
  }),
  http.post(path('/notifications/read-all'), async ({ request }) => {
    await pause();
    const user = currentUser(request);
    if (!user) return error(401, 'unauthorized');
    userNotifications(user.id).forEach((item) => {
      item.is_read = true;
    });
    return new HttpResponse(null, { status: 204 });
  }),
  ...projectHandlers({ path, currentUser, error, pause }),
  ...itemHandlers({ path, currentUser, error, pause }),
  ...drawingHandlers({ path, currentUser, error, pause }),
];
