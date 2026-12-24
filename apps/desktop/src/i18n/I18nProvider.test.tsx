import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import App from "../App";
import { LatestCard } from "../components/WaterQualityPanel";
import {
  SETTINGS_VERSION,
  THEME_OPTIONS,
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
        {observed.locale}|{observed.t("nav.overview")}|
        {observed.formatCount(17)}|{observed.formatMeasurement(5.5)}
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

  it("selects Gujarati and Tamil and renders translated text", () => {
    const gu = renderI18n({ locale: "gu" });
    expect(gu.observed?.locale).toBe("gu");
    expect(gu.observed?.t("nav.overview")).toBe("સારાંશ");
    expect(gu.observed?.t("app.languageLabel")).toBe("ભાષા");

    const ta = renderI18n({ locale: "ta" });
    expect(ta.observed?.locale).toBe("ta");
    expect(ta.observed?.t("nav.overview")).toBe("மேலோட்டம்");
    expect(ta.observed?.t("app.languageLabel")).toBe("மொழி");
  });

  it("persists a selection and restores it in a fresh provider", () => {
    const storage = createMemoryStorage();
    const first = renderI18n({ storage });
    for (const locale of ["en", "gu", "ta"] as const) {
      first.observed?.setLocale(locale);
      expect(JSON.parse(storage.getItem(LANGUAGE_SETTINGS_KEY) ?? "{}")).toEqual({
        version: 1,
        language: locale,
      });

      const restarted = renderI18n({ storage });
      expect(restarted.observed?.locale).toBe(locale);
      expect(restarted.observed?.t("nav.overview")).toBe(
        locale === "en" ? "Overview" : locale === "gu" ? "સારાંશ" : "மேலோட்டம்",
      );
    }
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
    guarded.observed?.setLocale("gu");
    guarded.observed?.setLocale("hi" as unknown as Locale);
    expect(guarded.storage.getItem(LANGUAGE_SETTINGS_KEY)).toBe(
      JSON.stringify({ version: 1, language: "gu" }),
    );
  });

  it("resets locale-specific unknown QC/evidence values as raw text while translating labels", () => {
    const html = renderToStaticMarkup(
      <I18nProvider storage={createMemoryStorage(storedLanguage("gu"))}>
        <LatestCard item={SIGNAL_ITEM} />
      </I18nProvider>,
    );

    expect(html).toContain("એકમ: mg/L");
    expect(html).toContain("mg/L");
    expect(html).toContain("2026-01-30 23:45:00");
    expect(html).not.toContain("2026-01-30T");
    expect(html).toContain("UNKNOWN_QC_CODE_X");
    expect(html).toContain("Unexpected backend evidence: KEEP_RAW_123");
    expect(html).not.toContain("No usable latest value");
  });

  it("throws a clear error when useTranslation is called outside a provider", () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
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

  it("renders a labelled, keyboard-operable native language selector with all endonyms", () => {
    try {
      const { html } = renderApp();

      const selectTag =
        html.match(/<select[^>]*id="finora-language-select"[^>]*>/)?.[0] ?? "";
      expect(selectTag).toContain('data-testid="language-select"');
      expect(selectTag).not.toContain("disabled");
      expect(selectTag).not.toContain('tabindex="-1"');
      expect(html).toMatch(
        /<label[^>]*for="finora-language-select"[^>]*>Language<\/label>/,
      );
      expect(html).toContain('<option value="en" selected="">English</option>');
      expect(html).toContain('<option value="gu">ગુજરાતી</option>');
      expect(html).toContain('<option value="ta">தமிழ்</option>');

      // The accepted theme selector remains present with all six options.
      expect(html).toContain('id="finora-theme-select"');
      for (const option of THEME_OPTIONS) {
        expect(html).toContain(`<option value="${option.value}"`);
        expect(html).toContain(`>${option.label}</option>`);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("renders Gujarati app text and keeps theme preference storage untouched", () => {
    try {
      const { html, storage } = renderApp({ locale: "gu", theme: "ocean" });
      expect(html).toContain("સારાંશ");
      expect(html).toContain("બેકએન્ડ કનેક્શન");
      expect(html).toContain('<option value="gu" selected="">ગુજરાતી</option>');
      expect(JSON.parse(storage.getItem(THEME_SETTINGS_KEY) ?? "{}")).toEqual({
        version: SETTINGS_VERSION,
        theme: "ocean",
      });
      expect(JSON.parse(storage.getItem(LANGUAGE_SETTINGS_KEY) ?? "{}")).toEqual({
        version: 1,
        language: "gu",
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("renders Tamil app text", () => {
    try {
      const { html } = renderApp({ locale: "ta" });
      expect(html).toContain("மேலோட்டம்");
      expect(html).toContain("பின்தள இணைப்பு");
      expect(html).toContain('<option value="ta" selected="">தமிழ்</option>');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
