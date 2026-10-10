import type { ReactNode } from 'react';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext, AuthProvider } from '../features/auth/AuthContext';
import { login } from '../features/auth/api';
import { setAccessToken } from '../lib/apiClient';
import { users } from '../mocks/data';

export async function renderSignedIn(ui: ReactNode, userId = 'dana', route = '/') {
  const user = users.find((candidate) => candidate.id === userId)!;
  const payload = await login(user.email, 'Retrievers2026');
  setAccessToken(payload.access_token, payload.expires_in);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return {
    client,
    ...render(
      <MemoryRouter initialEntries={[route]}>
        <QueryClientProvider client={client}>
          <AuthContext.Provider
            value={{
              user,
              booting: false,
              expired: false,
              signedOut: false,
              signIn() {},
              async signOut() {},
            }}
          >
            {ui}
          </AuthContext.Provider>
        </QueryClientProvider>
      </MemoryRouter>,
    ),
  };
}
export function renderWithAuth(ui: ReactNode, route = '/login') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <MemoryRouter initialEntries={[route]}>
      <QueryClientProvider client={client}>
        <AuthProvider>{ui}</AuthProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}
