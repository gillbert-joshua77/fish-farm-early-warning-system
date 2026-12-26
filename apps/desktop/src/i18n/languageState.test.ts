import { describe, expect, it, vi } from "vitest";

import { THEME_SETTINGS_KEY, loadThemePreference } from "../lib/settings";
import {
  LANGUAGE_SETTINGS_KEY,
  LANGUAGE_SETTINGS_VERSION,
  applyLanguageToDocument,
  isLanguageSettings,
  loadLanguagePreference,
  saveLanguagePreference,
} from "./languageState";
import { DEFAULT_LOCALE, LOCALES } from "./types";

function createMemoryStorage(initial?: Record<string, string>): Storage {
  const data = new Map<string, string>(Object.entries(initial ?? {}));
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

function createDocumentTarget() {
  const attributes = new Map<string, string>();
  return {
    attributes,
    target: {
      documentElement: {
        setAttribute: (name: string, value: string) => {
          attributes.set(name, value);
        },
      },
    } as unknown as Pick<Document, "documentElement">
  };
}

describe("language preference persistence", () => {
  it("defaults to English when no stored language exists", () => {
    const storage = createMemoryStorage();
    expect(DEFAULT_LOCALE).toBe("en");
    expect(LOCALES).toEqual(["en", "gu", "ta"]);
    expect(loadLanguagePreference(storage)).toBe("en");
  });

  it("uses a separate versioned key and normalises legacy preferences", () => {
    expect(LANGUAGE_SETTINGS_KEY).toBe("finora.desktop.language.v1");
    expect(LANGUAGE_SETTINGS_KEY).not.toBe(THEME_SETTINGS_KEY);

    // Legacy theme ocean stored as raw serialized value; ThemeProvider normalises on load.    const legacyStorage = createMemoryStorage();    legacyStorage.setItem(THEME_SETTINGS_KEY, JSON.stringify({ version: 1, theme: "ocean" }));    saveLanguagePreference("gu", legacyStorage);    expect(JSON.parse(legacyStorage.getItem(THEME_SETTINGS_KEY) ?? "{}")).toEqual({
      version: 1,
      theme: "ocean",
    });    expect(JSON.parse(legacyStorage.getItem(LANGUAGE_SETTINGS_KEY) ?? "{}")).toEqual({
      version: LANGUAGE_SETTINGS_VERSION,
      language: "gu",
    });    // Task: Legacy theme ocean normalises to dark; legacy language gu normalises to English.    expect(loadThemePreference(legacyStorage)).toBe("dark");    expect(loadLanguagePreference(legacyStorage)).toBe("en");
  });

  it("persists every supported locale and normalises to English on restore", () => {
    const storage = createMemoryStorage();
    for (const locale of LOCALES) {
      saveLanguagePreference(locale, storage);
      // Task requires normalising non-English preferences to English.
      expect(loadLanguagePreference(storage)).toBe("en");
    }
  });

  it("falls back to English for malformed, wrong-version, unsupported and missing values", () => {
    const storage = createMemoryStorage();
    const invalidPayloads = [
      "{not json",
      "null",
      '"gu"',
      JSON.stringify({ version: LANGUAGE_SETTINGS_VERSION }),
      JSON.stringify({ language: "gu" }),
      JSON.stringify({ version: 2, language: "gu" }),
      JSON.stringify({ version: LANGUAGE_SETTINGS_VERSION, language: "hi" }),
      JSON.stringify({ version: LANGUAGE_SETTINGS_VERSION, language: "fr" }),
      JSON.stringify({ version: LANGUAGE_SETTINGS_VERSION, language: "TA" }),
      JSON.stringify({ version: LANGUAGE_SETTINGS_VERSION, language: 7 }),
      JSON.stringify([1, 2, 3]),
    ];

    for (const payload of invalidPayloads) {
      storage.setItem(LANGUAGE_SETTINGS_KEY, payload);
      expect(loadLanguagePreference(storage)).toBe("en");
    }

    expect(isLanguageSettings({ version: 1, language: "ta" })).toBe(true);
    expect(isLanguageSettings({ version: 1, language: "en" })).toBe(true);
    expect(isLanguageSettings({ version: 1, language: "hi" })).toBe(false);
    expect(isLanguageSettings(null)).toBe(false);
  });

  it("ignores an unsupported locale on save and never crashes when storage throws", () => {
    const storage = createMemoryStorage();
    saveLanguagePreference("hi" as never, storage);
    expect(storage.getItem(LANGUAGE_SETTINGS_KEY)).toBeNull();

    expect(loadLanguagePreference(null)).toBe("en");
    expect(() => saveLanguagePreference("ta", null)).not.toThrow();

    const brokenStorage = {
      getItem: vi.fn(() => {
        throw new Error("SecurityError");
      }),
      setItem: vi.fn(() => {
        throw new Error("QuotaExceededError");
      }),
    } as unknown as Storage;

    expect(loadLanguagePreference(brokenStorage)).toBe("en");
    expect(() => saveLanguagePreference("gu", brokenStorage)).not.toThrow();
  });
});

describe("document language attributes", () => {
  it("updates lang for every locale and keeps dir ltr", () => {
    for (const locale of LOCALES) {
      const { attributes, target } = createDocumentTarget();
      applyLanguageToDocument(locale, target);
      expect(attributes.get("lang")).toBe(locale);
      expect(attributes.get("dir")).toBe("ltr");
    }
  });

  it("falls back to English lang for invalid values and ignores missing documents", () => {
    const { attributes, target } = createDocumentTarget();
    applyLanguageToDocument("hi" as never, target);
    expect(attributes.get("lang")).toBe("en");
    expect(attributes.get("dir")).toBe("ltr");

    expect(() => applyLanguageToDocument("gu", null)).not.toThrow();
    expect(() => applyLanguageToDocument("gu", undefined)).not.toThrow();
  });
});