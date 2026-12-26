/**
 * Guarded, versioned language preference storage and document lang helper.
 *
 * Language state is separate from the theme settings key so the accepted Task 1
 * theme persistence contract stays unchanged. Invalid, unsupported, wrong
 * version, malformed or unavailable storage always falls back to English.
 */

import { getSafeStorage } from "../lib/settings";
import { DEFAULT_LOCALE, isLocale, type Locale } from "./types";

export const LANGUAGE_SETTINGS_KEY = "finora.desktop.language.v1";
export const LANGUAGE_SETTINGS_VERSION = 1;

export interface LanguageSettings {
  version: typeof LANGUAGE_SETTINGS_VERSION;
  language: Locale;
}

export function isLanguageSettings(value: unknown): value is LanguageSettings {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as { version?: unknown; language?: unknown };
  return (
    candidate.version === LANGUAGE_SETTINGS_VERSION &&
    isLocale(candidate.language)
  );
}

/**
 * Passing null explicitly simulates unavailable storage; omitting the argument
 * uses the guarded browser storage.
 */
export function loadLanguagePreference(storage?: Storage | null): Locale {
  const target = storage === undefined ? getSafeStorage() : storage;
  if (target === null) {
    return DEFAULT_LOCALE;
  }

  try {
    const raw = target.getItem(LANGUAGE_SETTINGS_KEY);
    if (raw === null) {
      return DEFAULT_LOCALE;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!isLanguageSettings(parsed)) {
      return DEFAULT_LOCALE;
    }
    // Normalise any previously saved non-English preference to English.
    return DEFAULT_LOCALE;
  } catch {
    return DEFAULT_LOCALE;
  }
}

export function saveLanguagePreference(
  locale: Locale,
  storage?: Storage | null,
): void {
  if (!isLocale(locale)) {
    return;
  }
  const target = storage === undefined ? getSafeStorage() : storage;
  if (target === null) {
    return;
  }

  const settings: LanguageSettings = {
    version: LANGUAGE_SETTINGS_VERSION,
    language: locale,
  };

  try {
    target.setItem(LANGUAGE_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Storage quota or security errors must never break language switching.
  }
}

export type DocumentTarget = Pick<Document, "documentElement">;

/** Updates document lang and keeps the text direction fixed to ltr. */
export function applyLanguageToDocument(
  locale: Locale,
  documentTarget: DocumentTarget | null | undefined =
    typeof document === "undefined" ? null : document,
): void {
  if (documentTarget === null || documentTarget === undefined) {
    return;
  }
  try {
    const resolved = isLocale(locale) ? locale : DEFAULT_LOCALE;
    documentTarget.documentElement.setAttribute("lang", resolved);
    documentTarget.documentElement.setAttribute("dir", "ltr");
  } catch {
    // Never fail rendering when DOM attributes cannot be updated.
  }
}
