/**
 * Pure theme state helpers used by ThemeProvider.
 *
 * Separated from React so default resolution, system preference changes,
 * persistence and missing browser APIs can be tested in a Node test runner.
 */

import {
  isThemePreference,
  loadThemePreference,
  saveThemePreference,
  type ResolvedTheme,
  type ThemePreference,
} from "../lib/settings";

export type { ResolvedTheme, ThemePreference };

export interface SystemThemeQueryLike {
  readonly matches: boolean;
  addEventListener(
    type: "change",
    listener: (event: { matches: boolean }) => void,
  ): void;
  removeEventListener(
    type: "change",
    listener: (event: { matches: boolean }) => void,
  ): void;
  addListener?(listener: (event: { matches: boolean }) => void): void;
  removeListener?(listener: (event: { matches: boolean }) => void): void;
}

export type MatchMediaSource =
  | ((query: string) => SystemThemeQueryLike | null)
  | SystemThemeQueryLike
  | null
  | undefined;

export interface ThemeState {
  preference: ThemePreference;
  prefersDark: boolean;
  resolvedTheme: ResolvedTheme;
}

export function resolveTheme(
  preference: ThemePreference,
  prefersDark: boolean,
): ResolvedTheme {
  if (preference === "system") {
    return prefersDark ? "dark" : "light";
  }
  return preference;
}

export function getSystemThemeQuery(
  source: MatchMediaSource = undefined,
): SystemThemeQueryLike | null {
  try {
    if (typeof source === "function") {
      return source("(prefers-color-scheme: dark)");
    }
    if (source !== undefined && source !== null) {
      return source;
    }
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return null;
    }
    return window.matchMedia("(prefers-color-scheme: dark)");
  } catch {
    return null;
  }
}

/** Subscribes to OS theme changes; returns a safe unsubscribe function. */
export function subscribeToSystemTheme(
  listener: (prefersDark: boolean) => void,
  source: MatchMediaSource = undefined,
): () => void {
  const query = getSystemThemeQuery(source);
  if (query === null) {
    return () => {};
  }

  const handler = (event: { matches: boolean }): void => {
    listener(Boolean(event.matches));
  };

  try {
    if (typeof query.addEventListener === "function") {
      query.addEventListener("change", handler);
      return () => {
        try {
          query.removeEventListener("change", handler);
        } catch {
          // Ignore teardown errors from unavailable browser APIs.
        }
      };
    }
    if (typeof query.addListener === "function") {
      query.addListener(handler);
      return () => {
        try {
          query.removeListener?.(handler);
        } catch {
          // Ignore teardown errors from unavailable browser APIs.
        }
      };
    }
  } catch {
    return () => {};
  }

  return () => {};
}

export interface SystemThemeStore {
  subscribe: (onChange: () => void) => () => void;
  getSnapshot: () => boolean;
  getServerSnapshot: () => boolean;
}

/** External store for useSyncExternalStore with cached snapshots. */
export function createSystemThemeStore(
  source: MatchMediaSource = undefined,
): SystemThemeStore {
  let matches = Boolean(getSystemThemeQuery(source)?.matches);

  return {
    subscribe(onChange) {
      return subscribeToSystemTheme((nextMatches) => {
        if (nextMatches !== matches) {
          matches = nextMatches;
          onChange();
        }
      }, source);
    },
    getSnapshot: () => matches,
    getServerSnapshot: () => matches,
  };
}

/** Applies the resolved theme via data attributes only (no inline styles). */
export function applyThemeToDocument(
  resolvedTheme: ResolvedTheme,
  preference: ThemePreference,
  documentTarget: Document | null | undefined =
    typeof document === "undefined" ? null : document,
): void {
  if (documentTarget === null || documentTarget === undefined) {
    return;
  }
  try {
    documentTarget.documentElement.setAttribute("data-theme", resolvedTheme);
    documentTarget.documentElement.setAttribute("data-theme-mode", preference);
  } catch {
    // Never fail rendering when DOM attributes cannot be updated.
  }
}

export function loadInitialThemeState(
  storage?: Storage | null,
  source: MatchMediaSource = undefined,
): ThemeState {
  const preference = loadThemePreference(storage);
  const query = getSystemThemeQuery(source);
  const prefersDark = Boolean(query?.matches);
  return {
    preference,
    prefersDark,
    resolvedTheme: resolveTheme(preference, prefersDark),
  };
}

export function selectThemePreference(
  next: ThemePreference,
  prefersDark: boolean,
  storage?: Storage | null,
): ThemeState {
  const preference = isThemePreference(next) ? next : loadThemePreference(storage);
  saveThemePreference(preference, storage);
  return {
    preference,
    prefersDark,
    resolvedTheme: resolveTheme(preference, prefersDark),
  };
}
