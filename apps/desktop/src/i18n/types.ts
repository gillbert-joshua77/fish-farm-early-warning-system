/**
 * Core i18n types and pure translation resolution.
 *
 * English is the canonical source language. Gujarati and Tamil dictionaries
 * must contain the complete English key set at compile time. Missing or empty
 * entries still fall back to English at runtime as defensive protection.
 */

import { en, type TranslationKey } from "./messages/en";
import { gu } from "./messages/gu";
import { ta } from "./messages/ta";

export const LOCALES = ["en", "gu", "ta"] as const;

export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";

export const FULL_GU = gu;
export const FULL_TA = ta;


/** Endonym labels for the language selector. These do not change by locale. */
export const LANGUAGE_OPTIONS: ReadonlyArray<{ value: Locale; label: string }> = [
  { value: "en", label: "English" },
  { value: "gu", label: "ગુજરાતી" },
  { value: "ta", label: "தமிழ்" },
];

export type TranslationValues = Record<string, string | number>;
export type PartialMessages = Partial<Record<TranslationKey, string>>;
export type Dictionaries = Record<Locale, PartialMessages>;
export const DICTIONARIES: Dictionaries = {
  en: en as PartialMessages,
  gu: (gu as unknown as Record<string, string>) as PartialMessages,
  ta: (ta as unknown as Record<string, string>) as PartialMessages,
};

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

export function interpolate(template: string, values?: TranslationValues): string {
  if (values === undefined) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    if (Object.prototype.hasOwnProperty.call(values, name)) {
      return String(values[name]);
    }
    return match;
  });
}

/**
 * Resolve one key from a locale dictionary with English fallback.
 * Exported separately so fallback behaviour can be tested with partial data.
 */
export function translateMessage(
  messages: PartialMessages,
  fallback: PartialMessages,
  key: TranslationKey,
  values?: TranslationValues,
): string {
  const localized = messages[key];
  const template =
    typeof localized === "string" && localized.length > 0
      ? localized
      : (fallback[key] ?? key);
  return interpolate(template, values);
}

export function translate(
  locale: Locale,
  key: TranslationKey,
  values?: TranslationValues,
): string {
  const messages = DICTIONARIES[locale] ?? DICTIONARIES[DEFAULT_LOCALE];
  return translateMessage(messages, en, key, values);
}

/**
 * Maps only exact, known fixed UI error messages to translation keys.
 * Unknown backend or parser messages are returned unchanged as raw evidence.
 */
const KNOWN_ERROR_KEYS: ReadonlyArray<[string, TranslationKey]> = [
  ["Enter a pond ID before loading historical readings.", "errors.enterPondReadings"],
  ["Enter a pond ID before loading a historical summary.", "errors.enterPondSummary"],
  ["The historical readings could not be loaded.", "errors.readingsFailed"],
  ["The historical summary could not be loaded.", "errors.summaryFailed"],
  ["Local API returned invalid JSON.", "errors.invalidJson"],
  [
    "Local API returned an unexpected historical water-quality response.",
    "errors.unexpectedWq",
  ],
  [
    "Local API returned an unexpected historical preview response.",
    "errors.unexpectedPreview",
  ],
  ["Local API returned an unexpected health response.", "errors.unexpectedHealth"],
  ["The local API did not respond within 4 seconds.", "errors.timeout"],
  ["The local API did not respond within 8 seconds.", "errors.timeoutWeather"],
  [
    "Local API returned an unexpected weather response.",
    "errors.unexpectedWeather",
  ],
  ["The local API could not be reached.", "errors.unreachable"],
];

const HTTP_ERROR_PATTERN = /^Local API returned HTTP (\d{3})\.$/;

export function localizeKnownMessage(
  message: string,
  t: (key: TranslationKey, values?: TranslationValues) => string,
): string {
  for (const [known, key] of KNOWN_ERROR_KEYS) {
    if (message === known) {
      return t(key);
    }
  }
  const httpMatch = HTTP_ERROR_PATTERN.exec(message);
  if (httpMatch !== null) {
    return t("errors.http", { status: httpMatch[1] });
  }
  return message;
}

export type { TranslationKey };
