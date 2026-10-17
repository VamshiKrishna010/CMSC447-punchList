import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { AuthProvider, useAuth } from '../features/auth/AuthContext';
import { BootScreen } from './BootScreen';
import { AppearanceProvider } from '../features/settings/AppearanceContext';

const client = new QueryClient({
  defaultOptions: { queries: { staleTime: 15_000, retry: 1, refetchOnWindowFocus: true } },
});
function BootGate({ children }: { children: ReactNode }) {
  const { booting } = useAuth();
  return booting ? <BootScreen /> : children;
}
export function Providers({ children }: { children: ReactNode }) {
  return (
    <AppearanceProvider>
      <QueryClientProvider client={client}>
        <AuthProvider>
          <BootGate>{children}</BootGate>
        </AuthProvider>
      </QueryClientProvider>
    </AppearanceProvider>
  );
}
