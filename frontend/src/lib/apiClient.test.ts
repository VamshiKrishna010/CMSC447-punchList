import { afterEach, describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { server } from '../test/setup';
import { api, ApiError, onSessionExpired, setAccessToken } from './apiClient';

afterEach(() => vi.useRealTimers());
describe('Session handling', () => {
  it('shares one refresh across concurrent 401s and retries with the new bearer token', async () => {
    let refreshes = 0;
    server.use(
      http.get('/api/protected', ({ request }) =>
        request.headers.get('Authorization') === 'Bearer new-token'
          ? HttpResponse.json({ ok: true })
          : new HttpResponse(null, { status: 401 }),
      ),
      http.post('/api/auth/refresh', async () => {
        refreshes += 1;
        await new Promise((resolve) => setTimeout(resolve, 20));
        return HttpResponse.json({ access_token: 'new-token', expires_in: 900 });
      }),
    );
    setAccessToken('old-token');
    const results = await Promise.all([api('/protected'), api('/protected'), api('/protected')]);
    expect(results).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect(refreshes).toBe(1);
  });
  it('expires the session when refresh fails', async () => {
    const expired = vi.fn();
    const unsubscribe = onSessionExpired(expired);
    server.use(
      http.get('/api/protected', () => new HttpResponse(null, { status: 401 })),
      http.post('/api/auth/refresh', () => new HttpResponse(null, { status: 401 })),
    );
    await expect(api('/protected')).rejects.toMatchObject({ status: 401, code: 'refresh_invalid' });
    expect(expired).toHaveBeenCalledOnce();
    unsubscribe();
  });
  it('refreshes sixty seconds before expiration', async () => {
    const refreshed = vi.fn();
    server.use(
      http.post('/api/auth/refresh', () => {
        refreshed();
        return HttpResponse.json({ access_token: 'renewed', expires_in: 900 });
      }),
    );
    vi.useFakeTimers();
    setAccessToken('old-token', 900);
    await vi.advanceTimersByTimeAsync(839_000);
    expect(refreshed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(refreshed).toHaveBeenCalledOnce();
  });
  it('maps network failures to ApiError', async () => {
    server.use(http.get('/api/offline', () => HttpResponse.error()));
    await expect(api('/offline')).rejects.toBeInstanceOf(ApiError);
    await expect(api('/offline')).rejects.toMatchObject({ status: 0, code: 'network' });
  });
});
