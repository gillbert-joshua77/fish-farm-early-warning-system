/**
 * Safe, versioned localStorage wrapper for desktop UI preferences.
 *
 * Electron may run packaged pages from file:// where localStorage can be
 * unavailable or throw SecurityError, so every storage access is guarded and
 * invalid or unsupported values fall back to the documented default.
 */

export const THEME_SETTINGS_KEY = "finora.desktop.settings.v1";
export const SETTINGS_VERSION = 1;

export const THEME_PREFERENCES = [
  "light",
  "dark",
  "system",
  "ocean",
  "freshwater",
  "high-contrast",
] as const;

export type ThemePreference = (typeof THEME_PREFERENCES)[number];
export type ResolvedTheme = Exclude<ThemePreference, "system">;

export const DEFAULT_THEME_PREFERENCE: ThemePreference = "system";

export interface DesktopSettings {
  version: typeof SETTINGS_VERSION;
  theme: ThemePreference;
}

export const THEME_OPTIONS: ReadonlyArray<{
  value: ThemePreference;
  label: string;
}> = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
  { value: "ocean", label: "Ocean / Teal" },
  { value: "freshwater", label: "Freshwater / Green" },
  { value: "high-contrast", label: "High Contrast" },
];

export function isThemePreference(value: unknown): value is ThemePreference {
  return (
    typeof value === "string" &&
    (THEME_PREFERENCES as readonly string[]).includes(value)
  );
}

export function isDesktopSettings(value: unknown): value is DesktopSettings {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as { version?: unknown; theme?: unknown };
  return (
    candidate.version === SETTINGS_VERSION &&
    isThemePreference(candidate.theme)
  );
}

/** Returns null instead of throwing when browser storage is unavailable. */
export function getSafeStorage(): Storage | null {
  try {
    if (typeof window === "undefined" || typeof window.localStorage === "undefined") {
      return null;
    }
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * Passing null explicitly simulates unavailable storage; omitting the argument
 * uses the guarded browser storage.
 */
export function loadThemePreference(storage?: Storage | null): ThemePreference {
  const target = storage === undefined ? getSafeStorage() : storage;
  if (target === null) {
    return DEFAULT_THEME_PREFERENCE;
  }

  try {
    const raw = target.getItem(THEME_SETTINGS_KEY);
    if (raw === null) {
      return DEFAULT_THEME_PREFERENCE;
    }
    const parsed: unknown = JSON.parse(raw);
    return isDesktopSettings(parsed) ? parsed.theme : DEFAULT_THEME_PREFERENCE;
  } catch {
    return DEFAULT_THEME_PREFERENCE;
  }
}

export function saveThemePreference(
  theme: ThemePreference,
  storage?: Storage | null,
): void {
  const target = storage === undefined ? getSafeStorage() : storage;
  if (target === null) {
    return;
  }

  const settings: DesktopSettings = {
    version: SETTINGS_VERSION,
    theme,
  };

  try {
    target.setItem(THEME_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Storage quota or security errors must never break theme switching.
  }
}
