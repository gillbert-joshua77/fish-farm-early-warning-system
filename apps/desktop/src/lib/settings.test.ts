import { describe, expect, it, vi } from "vitest";

import {
  DEFAULT_THEME_PREFERENCE,
  SETTINGS_VERSION,
  THEME_OPTIONS,
  THEME_PREFERENCES,
  THEME_SETTINGS_KEY,
  getSafeStorage,
  isDesktopSettings,
  isThemePreference,
  loadThemePreference,
  saveThemePreference,
} from "./settings";

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => {
      data.delete(key);
    },
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

describe("versioned desktop settings", () => {
  it("defaults to dark when no stored preference exists", () => {
    const storage = createMemoryStorage();
    expect(DEFAULT_THEME_PREFERENCE).toBe("dark");
    expect(loadThemePreference(storage)).toBe("dark");
  });

  it("exposes exactly the two supported themes with accessible labels", () => {
    expect([...THEME_PREFERENCES]).toEqual([
      "light",
      "dark",
    ]);
    expect(THEME_OPTIONS.map((option) => option.value)).toEqual([
      ...THEME_PREFERENCES,
    ]);
    for (const option of THEME_OPTIONS) {
      expect(isThemePreference(option.value)).toBe(true);
      expect(option.label.length).toBeGreaterThan(0);
    }
  });

  it("validates versioned settings objects and theme values", () => {
    expect(
      isDesktopSettings({ version: SETTINGS_VERSION, theme: "ocean" }),
    ).toBe(true);
    expect(isDesktopSettings({ version: 1, theme: "invalid" })).toBe(false);
    expect(isDesktopSettings({ version: 2, theme: "ocean" })).toBe(false);
    expect(isDesktopSettings({ theme: "ocean" })).toBe(false);
    expect(isDesktopSettings(null)).toBe(false);
    expect(isThemePreference(" HIGH-CONTRAST ")).toBe(false);
  });

  it("persists a valid preference as versioned JSON and reloads it", () => {
    const storage = createMemoryStorage();
    for (const theme of THEME_PREFERENCES) {
      saveThemePreference(theme, storage);
      expect(JSON.parse(storage.getItem(THEME_SETTINGS_KEY) ?? "{}")).toEqual({
        version: SETTINGS_VERSION,
        theme,
      });
      expect(loadThemePreference(storage)).toBe(theme);
    }
  });

  it("recovers from corrupted, legacy and invalid stored values", () => {
    const storage = createMemoryStorage();
    const invalidPayloads = [
      "{not json",
      "null",
      '"dark"',
      JSON.stringify({ version: 99, theme: "dark" }),
      JSON.stringify({ version: SETTINGS_VERSION, theme: "neon" }),
      JSON.stringify({ version: SETTINGS_VERSION }),
    ];

    for (const payload of invalidPayloads) {
      storage.setItem(THEME_SETTINGS_KEY, payload);
      expect(loadThemePreference(storage)).toBe(DEFAULT_THEME_PREFERENCE);
    }
  });

  it("operates safely when storage APIs are unavailable or throw", () => {
    expect(loadThemePreference(null)).toBe(DEFAULT_THEME_PREFERENCE);
        expect(loadThemePreference(null)).toBe(DEFAULT_THEME_PREFERENCE);
    expect(() => saveThemePreference("light", null)).not.toThrow();

    const brokenStorage = {
      getItem: vi.fn(() => {
        throw new Error("SecurityError");
      }),
      setItem: vi.fn(() => {
        throw new Error("QuotaExceededError");
      }),
    } as unknown as Storage;

    expect(loadThemePreference(brokenStorage)).toBe(DEFAULT_THEME_PREFERENCE);
    expect(() => saveThemePreference("light", brokenStorage)).not.toThrow();
    expect(getSafeStorage()).toBeNull();
  });
});
