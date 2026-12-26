/**
 * Pure locale-aware formatting helpers built on Intl.
 *
 * Safety rules:
 * - These helpers format runtime UI values only (for example the backend
 *   health "checked at" instant, UI counts and latest measurement display).
 * - Original historical source timestamps must be rendered as literal source
 *   text. Never pass source timestamps through date parsing or timezone
 *   conversion. Callers keep those strings unchanged.
 * - Chart geometry and SVG axis labels stay language-neutral (formatNumber) so
 *   chart positions, scales and tests do not change.
 */

import { DEFAULT_LOCALE, isLocale, type Locale } from "./types";

function safeLocale(locale: Locale): Locale {
  return isLocale(locale) ? locale : DEFAULT_LOCALE;
}

/**
 * Source timestamps such as "2026-01-30 23:45:00" have no verified timezone.
 * "new Date" would invent one, so only strict ISO instants with an explicit
 * timezone designator are accepted. Everything else is returned unchanged.
 */
const STRICT_ISO_INSTANT_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

/**
 * Formats a runtime ISO instant for UI display in the selected locale.
 * Returns the original string when the value is not a strict ISO instant.
 */
export function formatUiDateTime(locale: Locale, isoInstant: string): string {
  if (!STRICT_ISO_INSTANT_PATTERN.test(isoInstant)) {
    return isoInstant;
  }
  const date = new Date(isoInstant);
  if (Number.isNaN(date.getTime())) {
    return isoInstant;
  }
  try {
    return new Intl.DateTimeFormat(safeLocale(locale), {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(date);
  } catch {
    return isoInstant;
  }
}

/** Locale-aware integer count formatting for UI summary numbers. */
export function formatUiCount(locale: Locale, value: number): string {
  if (!Number.isFinite(value)) {
    return String(value);
  }
  try {
    return new Intl.NumberFormat(safeLocale(locale), {
      maximumFractionDigits: 0,
    }).format(value);
  } catch {
    return String(value);
  }
}

/**
 * Locale-aware decimal formatting for latest measurement display only.
 * The underlying API numeric value is preserved by the caller.
 */
export function formatUiMeasurement(locale: Locale, value: number): string {
  if (!Number.isFinite(value)) {
    return String(value);
  }
  try {
    return new Intl.NumberFormat(safeLocale(locale), {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return String(value);
  }
}
