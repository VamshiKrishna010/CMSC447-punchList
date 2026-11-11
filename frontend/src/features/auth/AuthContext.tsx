import {
  createContext,
  startTransition,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  clearSession,
  onSessionExpired,
  refreshSession,
  setAccessToken,
} from '../../lib/apiClient';
import type { CurrentUser } from '../../lib/types';
import { getMe, logout } from './api';

type Auth = {
  user: CurrentUser | null;
  booting: boolean;
  expired: boolean;
  signedOut: boolean;
  signIn: (payload: { user: CurrentUser; access_token: string; expires_in: number }) => void;
  signOut: () => Promise<void>;
};
export const AuthContext = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [booting, setBooting] = useState(true);
  const [expired, setExpired] = useState(false);
  const [signedOut, setSignedOut] = useState(false);
  const queryClient = useQueryClient();
  useEffect(
    () =>
      onSessionExpired(() => {
        setUser(null);
        setExpired(true);
        setSignedOut(false);
        queryClient.clear();
      }),
    [queryClient],
  );
  useEffect(() => {
    let active = true;
    refreshSession()
      .then(getMe)
      .then((me) => {
        if (active) setUser(me);
      })
      .catch(() => {
        /* No refresh cookie means the visitor is signed out. */
      })
      .finally(() => {
        if (active) setBooting(false);
      });
    return () => {
      active = false;
    };
  }, []);
  const signIn = useCallback(
    (payload: { user: CurrentUser; access_token: string; expires_in: number }) => {
      queryClient.clear();
      setAccessToken(payload.access_token, payload.expires_in);
      setExpired(false);
      setSignedOut(false);
      setUser(payload.user);
    },
    [queryClient],
  );
  const signOut = useCallback(async () => {
    try {
      await logout();
    } catch {
      /* Signing out locally must succeed even when the API is unavailable. */
    }
    clearSession();
    startTransition(() => {
      setUser(null);
      setExpired(false);
      setSignedOut(true);
      queryClient.clear();
    });
  }, [queryClient]);
  return (
    <AuthContext.Provider value={{ user, booting, expired, signedOut, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('AuthProvider is required');
  return auth;
}
