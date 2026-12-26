/**
 * Safe, versioned localStorage wrapper for desktop UI preferences.
 *
 * Electron may run packaged pages from file:// where localStorage can be
 * unavailable or throw SecurityError, so every storage access is guarded and
 * invalid or unsupported values fall back to the documented default.
 */

/** Theme settings storage key. */
export const THEME_SETTINGS_KEY = "finora.desktop.settings.v1";

/** Version marker for the theme settings format. */
export const SETTINGS_VERSION = 1;

/** Supported theme preferences shown in the UI. */
export const THEME_PREFERENCES = [
  "light",
  "dark",
] as const;

/** Legacy theme values accepted for migration but no longer shown in the UI. */
export const LEGACY_THEME_PREFERENCES = [
  "system",
  "ocean",
  "freshwater",
  "high-contrast",
] as const;

/** Theme preference type: only light and dark are supported. */
export type ThemePreference = (typeof THEME_PREFERENCES)[number];
export type ResolvedTheme = Exclude<ThemePreference, "system">;

/** The default theme preference when none is stored. */
export const DEFAULT_THEME_PREFERENCE: ThemePreference = "dark";

/** Desktop settings versioned interface. */
export interface DesktopSettings {
  version: typeof SETTINGS_VERSION;
  theme: ThemePreference;
}

/** All available theme options shown in the UI (only light and dark). */
export const THEME_OPTIONS: ReadonlyArray<{
  value: ThemePreference;
  label: string;
}> = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

/** Returns true for supported theme preference values. */
export function isThemePreference(value: unknown): value is ThemePreference {
  return (
    typeof value === "string" && (THEME_PREFERENCES as readonly string[]).includes(value)
  );
}

/** Returns true for legacy or supported theme values. */
export function isLegacyOrSupportedTheme(value: unknown): boolean {
  return (
    typeof value === "string" &&
    ((THEME_PREFERENCES as readonly string[]).includes(value) ||
      (LEGACY_THEME_PREFERENCES as readonly string[]).includes(value))
  );
}

/** Validates a versioned desktop settings object. */
export function isDesktopSettings(value: unknown): value is DesktopSettings {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as { version?: unknown; theme?: unknown };
  return (
    candidate.version === SETTINGS_VERSION &&
    isLegacyOrSupportedTheme(candidate.theme)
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
    if (!isDesktopSettings(parsed)) {
      return DEFAULT_THEME_PREFERENCE;
    }
    const theme = (parsed as { theme: unknown }).theme as string;
    if (isThemePreference(theme)) {
      return theme;
    }
    // Normalise any legacy preference to a supported theme.
    const legacyMap: Record<string, ThemePreference> = {
      "system": "light",
      "ocean": "dark",
      "freshwater": "light",
      "high-contrast": "dark",
    };
    return legacyMap[theme] ?? "dark";
  } catch {
    return DEFAULT_THEME_PREFERENCE;
  }
}

/**
 * Saves a supported theme preference. Passing null for storage simulates
 * unavailable browser APIs and will silently no-op.
 */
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

