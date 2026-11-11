import '@testing-library/jest-dom/vitest';
import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest';
import { cleanup } from '@testing-library/react';
import { setupServer } from 'msw/node';
import { handlers, resetMockState } from '../mocks/handlers';
import { clearSession } from '../lib/apiClient';

export const server = setupServer(...handlers);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
beforeEach(() => {
  clearSession();
  sessionStorage.clear();
  resetMockState();
  window.history.replaceState({}, '', '/?mockDelay=0');
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: query.includes('1024'),
      media: query,
      addEventListener() {},
      removeEventListener() {},
    }),
  });
  if (!window.PointerEvent) window.PointerEvent = MouseEvent as typeof PointerEvent;
  HTMLElement.prototype.scrollIntoView = () => {};
  HTMLElement.prototype.hasPointerCapture = () => false;
  HTMLElement.prototype.setPointerCapture = () => {};
  HTMLElement.prototype.releasePointerCapture = () => {};
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
  clearSession();
});
afterAll(() => server.close());
