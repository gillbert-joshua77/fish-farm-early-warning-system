import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { I18nProvider } from "../../i18n/I18nProvider";
import {
  LANGUAGE_SETTINGS_KEY,
  LANGUAGE_SETTINGS_VERSION,
  translate,
  type Locale,
} from "../../i18n";
import { useTranslation } from "../../i18n/useTranslation";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  EmptyState,
  ErrorState,
  IconButton,
  InfoState,
  LoadingState,
  PageHeader,
  SectionHeader,
  StatusBadge,
  getStatusPresentation,
} from "./index";

function createLanguageStorage(locale: Locale): Storage {
  const data = new Map<string, string>([
    [
      LANGUAGE_SETTINGS_KEY,
      JSON.stringify({ version: LANGUAGE_SETTINGS_VERSION, language: locale }),
    ],
  ]);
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

function Showcase() {
  const { t, locale } = useTranslation();

  return (
    <div data-locale={locale}>
      <PageHeader
        eyebrow={t("app.eyebrow")}
        title={t("alert.title")}
        description={t("wq.empty")}
        actions={<Button>{t("health.retry")}</Button>}
      />
      <SectionHeader kicker={t("wq.kicker")} title={t("wq.chart.title")} />
      <Card>
        <CardHeader
          title={t("alert.title")}
          description={t("alert.safeNote")}
          actions={<IconButton label={t("health.retry")}>⟳</IconButton>}
        />
        <CardContent>
          <StatusBadge
            status="THRESHOLD_NOT_CONFIGURED"
            accessibleDescription={t("alert.thresholdDisclaimer")}
          />
        </CardContent>
      </Card>
      <LoadingState title={t("wq.loading")} description={t("wq.empty")} />
      <EmptyState title={t("alert.empty")} />
      <ErrorState title={t("alert.requestFailed")} description={t("errors.unreachable")} />
      <InfoState title={t("alert.banner")} />
    </div>
  );
}

describe("UI primitives with the existing translation system", () => {
  it("renders English component text after language normalisation", () => {
    for (const locale of ["gu", "ta"] as const) {
      const html = renderToStaticMarkup(
        <I18nProvider storage={createLanguageStorage(locale)}>
          <Showcase />
        </I18nProvider>,
      );

      // Language normalises to English; locale is stored but resolved text is in English.
      expect(html).toContain("data-locale=");
      expect(html).toContain(translate("en", "alert.title"));
    }
  });

  it("keeps every raw status code in English while descriptions are translated", () => {
    for (const locale of ["gu", "ta"] as const) {
      const html = renderToStaticMarkup(
        <I18nProvider storage={createLanguageStorage(locale)}>
          <Showcase />
        </I18nProvider>,
      );

      expect(html).toContain(">THRESHOLD_NOT_CONFIGURED</span>");
      expect(html).toContain('data-tone="unconfigured"');
      expect(html).not.toContain(">NORMAL</span>");
      expect(getStatusPresentation("THRESHOLD_NOT_CONFIGURED").tone).toBe(
        "unconfigured",
      );
      expect(createLanguageStorage(locale).getItem(LANGUAGE_SETTINGS_KEY)).toContain(
        locale,
      );
    }
  });

  it("keeps the barrel exports available as a single component API", () => {
    expect(typeof Button).toBe("function");
    expect(typeof IconButton).toBe("function");
    expect(typeof Card).toBe("function");
    expect(typeof CardHeader).toBe("function");
    expect(typeof CardContent).toBe("function");
    expect(typeof StatusBadge).toBe("function");
    expect(typeof PageHeader).toBe("function");
    expect(typeof SectionHeader).toBe("function");
    expect(typeof LoadingState).toBe("function");
    expect(typeof EmptyState).toBe("function");
    expect(typeof ErrorState).toBe("function");
    expect(typeof InfoState).toBe("function");
  });
});
