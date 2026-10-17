import { createContext, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';

type Appearance = 'light' | 'dark' | 'system';
const storageKey = 'punchlist-appearance';
const AppearanceContext = createContext<{
  appearance: Appearance;
  setAppearance: (value: Appearance) => void;
  storageFailed: boolean;
} | null>(null);

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [appearance, updateAppearance] = useState<Appearance>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      return saved === 'light' || saved === 'dark' ? saved : 'system';
    } catch {
      return 'system';
    }
  });
  const [storageFailed, setStorageFailed] = useState(false);
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      document.documentElement.dataset.theme =
        appearance === 'system' ? (media.matches ? 'dark' : 'light') : appearance;
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [appearance]);
  function setAppearance(value: Appearance) {
    updateAppearance(value);
    try {
      localStorage.setItem(storageKey, value);
      setStorageFailed(false);
    } catch {
      setStorageFailed(true);
    }
  }
  return (
    <AppearanceContext.Provider value={{ appearance, setAppearance, storageFailed }}>
      {children}
    </AppearanceContext.Provider>
  );
}

export function useAppearance() {
  const context = useContext(AppearanceContext);
  if (!context) throw new Error('AppearanceProvider is required');
  return context;
}
