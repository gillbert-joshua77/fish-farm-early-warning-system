import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import {
  isThemePreference,
  loadThemePreference,
  saveThemePreference,
  type ResolvedTheme,
  type ThemePreference,
} from "../lib/settings";
import {
  applyThemeToDocument,
  createSystemThemeStore,
  resolveTheme,
  type MatchMediaSource,
} from "./themeState";

export interface ThemeContextValue {
  preference: ThemePreference;
  resolvedTheme: ResolvedTheme;
  setPreference: (next: ThemePreference) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export interface ThemeProviderProps {
  children: ReactNode;
  /** Optional storage override, primarily for isolated tests. */
  storage?: Storage | null;
  /** Optional matchMedia override, primarily for isolated tests. */
  matchMedia?: MatchMediaSource;
}

export function ThemeProvider({
  children,
  storage,
  matchMedia,
}: ThemeProviderProps) {
  const [preference, setPreferenceState] = useState<ThemePreference>(() =>
    loadThemePreference(storage),
  );
  const systemStore = useMemo(() => createSystemThemeStore(matchMedia), [matchMedia]);
  const prefersDark = useSyncExternalStore(
    systemStore.subscribe,
    systemStore.getSnapshot,
    systemStore.getServerSnapshot,
  );
  const resolvedTheme = resolveTheme(preference, prefersDark);

  useLayoutEffect(() => {
    applyThemeToDocument(
      resolvedTheme,
      preference,
      typeof document === "undefined" ? null : document,
    );
  }, [resolvedTheme, preference]);

  const setPreference = useCallback(
    (next: ThemePreference) => {
      if (!isThemePreference(next)) {
        return;
      }
      setPreferenceState(next);
      saveThemePreference(next, storage);
    },
    [storage],
  );

  const value = useMemo<ThemeContextValue>(
    () => ({ preference, resolvedTheme, setPreference }),
    [preference, resolvedTheme, setPreference],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (context === null) {
    throw new Error("useTheme must be used within a ThemeProvider.");
  }
  return context;
}
