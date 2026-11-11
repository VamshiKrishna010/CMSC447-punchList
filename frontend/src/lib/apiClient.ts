import type { z } from 'zod';

export class ApiError extends Error {
  status: number;
  code: string;
  retryAfterSeconds?: number;
  constructor(status: number, code: string, retryAfterSeconds?: number) {
    super(code);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

const baseUrl = import.meta.env.VITE_API_BASE_URL || '/api';
let accessToken: string | null = null;
let refreshPromise: Promise<void> | null = null;
let refreshTimer: ReturnType<typeof setTimeout> | undefined;
let sessionGeneration = 0;
const expiryListeners = new Set<() => void>();

export function setAccessToken(token: string | null, expiresIn = 900) {
  accessToken = token;
  clearTimeout(refreshTimer);
  if (token)
    refreshTimer = setTimeout(
      () => {
        void refreshSession().catch(expireSession);
      },
      Math.max(1, expiresIn - 60) * 1000,
    );
}

export function clearSession() {
  sessionGeneration += 1;
  setAccessToken(null);
}

export function onSessionExpired(listener: () => void) {
  expiryListeners.add(listener);
  return () => {
    expiryListeners.delete(listener);
  };
}

function expireSession() {
  clearSession();
  expiryListeners.forEach((listener) => listener());
}

async function request(path: string, init: RequestInit): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  if (init.body) headers.set('Content-Type', 'application/json');
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  try {
    return await fetch(`${baseUrl}${path}`, { ...init, headers, credentials: 'include' });
  } catch {
    throw new ApiError(0, 'network');
  }
}

async function responseError(response: Response) {
  const body = await response.json().catch(() => null);
  const detail = body?.detail;
  return new ApiError(
    response.status,
    detail?.code ?? 'unknown',
    detail?.retry_after_seconds ?? body?.retry_after_seconds,
  );
}

export function refreshSession(): Promise<void> {
  if (!refreshPromise) {
    const generation = sessionGeneration;
    refreshPromise = (async () => {
      const response = await request('/auth/refresh', { method: 'POST' });
      if (!response.ok) throw await responseError(response);
      const data: { access_token: string; expires_in: number } = await response.json();
      if (generation !== sessionGeneration) throw new ApiError(401, 'refresh_invalid');
      setAccessToken(data.access_token, data.expires_in);
    })().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

export async function api<T>(
  path: string,
  init: RequestInit = {},
  schema?: z.ZodType<T>,
): Promise<T> {
  let response = await request(path, init);
  if (response.status === 401 && !path.startsWith('/auth/')) {
    try {
      await refreshSession();
    } catch {
      expireSession();
      throw new ApiError(401, 'refresh_invalid');
    }
    response = await request(path, init);
    if (response.status === 401) expireSession();
  }
  if (!response.ok) throw await responseError(response);
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  const data: unknown = text ? JSON.parse(text) : undefined;
  return schema ? schema.parse(data) : (data as T);
}
