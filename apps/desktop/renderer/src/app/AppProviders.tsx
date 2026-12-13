import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import type { ColorMode } from '../ui/tokens/colors';
import { themeVariables } from '../ui/tokens/theme';

export type ThemePreference = ColorMode | 'system';
const STORAGE_KEY = 'etd.appearance.theme';
const DARK_QUERY = '(prefers-color-scheme: dark)';
function readPreference(): ThemePreference {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    if (value === 'light' || value === 'dark' || value === 'system') return value;
  } catch { /* Local appearance must not block the application. */ }
  return 'system';
}
function systemMode(): ColorMode {
  return typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches ? 'dark' : 'light';
}
const AppearanceContext = createContext<{ preference: ThemePreference; mode: ColorMode; setPreference: (value: ThemePreference) => void }>({
  preference: 'system', mode: 'light', setPreference: () => undefined,
});
export const useAppearance = () => useContext(AppearanceContext);

export function AppProviders({ children }: { children: ReactNode }) {
  const [preference, setPreference] = useState(readPreference);
  const [system, setSystem] = useState(systemMode);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia(DARK_QUERY);
    const update = () => setSystem(media.matches ? 'dark' : 'light');
    update(); media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  useEffect(() => { try { localStorage.setItem(STORAGE_KEY, preference); } catch { /* Nonessential setting. */ } }, [preference]);
  const mode = preference === 'system' ? system : preference;
  useLayoutEffect(() => {
    const root = document.documentElement;
    const previous = root.getAttribute('data-etd-theme');
    const variables = themeVariables(mode);
    const saved = Object.keys(variables).map(key => [key, root.style.getPropertyValue(key), root.style.getPropertyPriority(key)] as const);
    root.setAttribute('data-etd-theme', mode);
    for (const [key, value] of Object.entries(variables)) root.style.setProperty(key, value);
    return () => {
      if (previous === null) root.removeAttribute('data-etd-theme'); else root.setAttribute('data-etd-theme', previous);
      for (const [key, value, priority] of saved) { if (value) root.style.setProperty(key, value, priority); else root.style.removeProperty(key); }
    };
  }, [mode]);
  const context = useMemo(() => ({ preference, mode, setPreference }), [preference, mode]);
  return <AppearanceContext.Provider value={context}>{children}</AppearanceContext.Provider>;
}
