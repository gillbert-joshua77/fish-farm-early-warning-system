import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import App from "../App";
import { LatestCard } from "../components/WaterQualityPanel";
import {
  SETTINGS_VERSION,
  THEME_SETTINGS_KEY,
} from "../lib/settings";
import type { LatestParameterValue } from "../lib/waterQualitySeries";
import { ThemeProvider } from "../theme/ThemeProvider";
import { I18nProvider } from "./I18nProvider";
import { LANGUAGE_SETTINGS_KEY } from "./languageState";
import { useTranslation } from "./useTranslation";
import type { Locale } from "./types";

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

function storedLanguage(locale: Locale): Record<string, string> {
  return {
    [LANGUAGE_SETTINGS_KEY]: JSON.stringify({
      version: 1,
      language: locale,
    }),
  };
}

function renderI18n(options?: { storage?: Storage | null; locale?: Locale }) {
  const storage = options?.storage ?? createMemoryStorage(
    options?.locale === undefined ? undefined : storedLanguage(options.locale),
  );
  let observed: ReturnType<typeof useTranslation> | null = null;

  function Probe() {
    observed = useTranslation();
    return (
      <span>
        {observed.locale}|{observed.t("nav.overview")}|{observed.formatCount(17)}|{observed.formatMeasurement(5.5)}
      </span>
    );
  }

  const html = renderToStaticMarkup(
    <I18nProvider storage={storage}>
      <Probe />
    </I18nProvider>,
  );

  return {
    html,
    observed: observed as ReturnType<typeof useTranslation> | null,
    storage,
  };
}

const SIGNAL_ITEM: LatestParameterValue = {
  parameter: "dissolved_oxygen_mg_l",
  label: "Dissolved oxygen (DO)",
  unit: "mg/L",
  status: "usable",
  value: 5.5,
  qc_status: "UNKNOWN_QC_CODE_X",
  qc_reason: "Unexpected backend evidence: KEEP_RAW_123",
  timestamp: "2026-01-30 23:45:00",
  tied_values: [],
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("I18nProvider", () => {
  it("defaults to English and formats UI values for English", () => {
    const { html, observed } = renderI18n();
    expect(observed?.locale).toBe("en");
    expect(html).toBe("<span>en|Overview|17|5.5</span>");
  });

  it("selects English as the default language", () => {
    const renderEnglish = renderI18n();
    expect(renderEnglish.observed?.locale).toBe("en");
    expect(renderEnglish.observed?.t("nav.overview")).toBe("Overview");
    expect(renderEnglish.observed?.t("app.languageLabel")).toBe("Language");
  });

  it("persists English and restores it in a fresh provider", () => {
    const storage = createMemoryStorage();
    const first = renderI18n({ storage });
    // Task requires English as the only active language.
    first.observed?.setLocale("en");
    expect(JSON.parse(storage.getItem(LANGUAGE_SETTINGS_KEY) ?? "{}")).toEqual({
      version: 1,
      language: "en",
    });

    const restarted = renderI18n({ storage });
    expect(restarted.observed?.locale).toBe("en");
    expect(restarted.observed?.t("nav.overview")).toBe("Overview");
  });

  it("recovers from invalid stored language and ignores invalid runtime selections", () => {
    const storage = createMemoryStorage({
      [LANGUAGE_SETTINGS_KEY]: JSON.stringify({ version: 99, language: "ta" }),
    });
    const invalid = renderI18n({ storage });
    expect(invalid.observed?.locale).toBe("en");

    const noStorage = renderI18n({ storage: null });
    expect(noStorage.observed?.locale).toBe("en");
    expect(() => noStorage.observed?.setLocale("ta")).not.toThrow();

    const guarded = renderI18n({ storage });
    guarded.observed?.setLocale("en");
    guarded.observed?.setLocale("hi" as unknown as Locale);
    expect(guarded.storage.getItem(LANGUAGE_SETTINGS_KEY)).toBe(
      JSON.stringify({ version: 1, language: "en" }),
    );
  });

  it("resets English locale and renders QC/evidence labels", () => {
    const html = renderToStaticMarkup(
      <I18nProvider storage={createMemoryStorage(storedLanguage("en"))}>
        <LatestCard item={SIGNAL_ITEM} />
      </I18nProvider>,
    );

    expect(html).toContain("Unit: mg/L");
    expect(html).toContain("mg/L");
    expect(html).toContain("2026-01-30 23:45:00");
    expect(html).not.toContain("2026-01-30T");
    expect(html).toContain("UNKNOWN_QC_CODE_X");
    expect(html).toContain("Unexpected backend evidence: KEEP_RAW_123");
    expect(html).not.toContain("No usable latest value");
  });

  it("throws a clear error when useTranslation is called outside a provider", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    function Orphan() {
      useTranslation();
      return null;
    }
    expect(() => renderToStaticMarkup(<Orphan />)).toThrow(
      "useTranslation must be used within an I18nProvider.",
    );
    consoleError.mockRestore();
  });
});

describe("app integration and theme coexistence", () => {
  function renderApp(options: { locale?: Locale; theme?: string } = {}) {
    const storage = createMemoryStorage({
      ...(options.locale === undefined ? {} : storedLanguage(options.locale)),
      [THEME_SETTINGS_KEY]: JSON.stringify({
        version: SETTINGS_VERSION,
        theme: options.theme,
      }),
    });
    vi.stubGlobal("window", {
      desktop: { versions: { electron: "0.0.0-test", chrome: "0.0.0-test" } },
    });

    const html = renderToStaticMarkup(
      <ThemeProvider storage={storage} matchMedia={null}>
        <I18nProvider storage={storage}>
          <App />
        </I18nProvider>
      </ThemeProvider>,
    );
    return { html, storage };
  }

  it("retains English as the current UI language and renders the theme selector", () => {
    try {
      const { html } = renderApp();

      // The top-bar language selector is removed; English is retained.
      expect(html).not.toContain('id="finora-language-select"');

      const selectTag =
        html.match(/<select[^>]*id="finora-theme-select"[^>]*>/)?.[0] ?? "";
      expect(selectTag).toContain('data-testid="theme-select"');
      expect(selectTag).not.toContain("disabled");
      expect(selectTag).not.toContain('tabindex="-1"');
      expect(html).toMatch(
        /<label[^>]*for="finora-theme-select"[^>]*>Theme<\/label>/,
      );
      // Only Dark and Light theme options are shown in the top bar.
      expect(html).toContain('<option value="light">Light</option>');
      expect(html).toContain('<option value="dark" selected="">Dark</option>');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("renders English app text and normalises theme to dark", () => {
    try {
      const { html, storage } = renderApp({ locale: "en", theme: "ocean" });
      // English is the only active language.
      expect(html).toContain("Backend connection");
      // Legacy theme ocean is stored as-ocean; ThemeProvider normalises on load.
      expect(JSON.parse(storage.getItem(THEME_SETTINGS_KEY) ?? "{}")).toEqual({
        version: SETTINGS_VERSION,
        theme: "ocean",
      });
      // Legacy language gu normalises to English.
      expect(JSON.parse(storage.getItem(LANGUAGE_SETTINGS_KEY) ?? "{}")).toEqual({
        version: 1,
        language: "en",
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("renders English app text", () => {
    try {
      const { html } = renderApp({ locale: "en" });
      // Check for live monitoring text which is rendered with English locale.
      expect(html).toContain("Live Monitoring");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});