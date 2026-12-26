import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import {
  formatUiCount,
  formatUiDateTime,
  formatUiMeasurement,
} from "./format";
import {
  applyLanguageToDocument,
  loadLanguagePreference,
  saveLanguagePreference,
} from "./languageState";
import {
  isLocale,
  translate,
  type Locale,
  type TranslationKey,
  type TranslationValues,
} from "./types";

export interface I18nContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  t: (key: TranslationKey, values?: TranslationValues) => string;
  formatDateTime: (isoInstant: string) => string;
  formatCount: (value: number) => string;
  formatMeasurement: (value: number) => string;
}

export const I18nContext = createContext<I18nContextValue | null>(null);

export interface I18nProviderProps {
  children: ReactNode;
  /** Optional storage override, primarily for isolated tests. */
  storage?: Storage | null;
}

export function I18nProvider({ children, storage }: I18nProviderProps) {
  const [locale, setLocaleState] = useState<Locale>(() =>
    loadLanguagePreference(storage),
  );

  useEffect(() => {
    applyLanguageToDocument(
      locale,
      typeof document === "undefined" ? null : document,
    );
  }, [locale]);

  const setLocale = useCallback(
    (next: Locale) => {
      if (!isLocale(next)) {
        return;
      }
      setLocaleState(next);
      saveLanguagePreference(next, storage);
    },
    [storage],
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale,
      t: (key, values) => translate(locale, key, values),
      formatDateTime: (isoInstant) => formatUiDateTime(locale, isoInstant),
      formatCount: (value) => formatUiCount(locale, value),
      formatMeasurement: (value) => formatUiMeasurement(locale, value),
    }),
    [locale, setLocale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
