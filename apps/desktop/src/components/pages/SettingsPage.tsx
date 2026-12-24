import { useTranslation } from "../../i18n/useTranslation";
import { LANGUAGE_OPTIONS, type Locale } from "../../i18n";
import { THEME_OPTIONS, type ThemePreference } from "../../lib/settings";
import { useTheme } from "../../theme/ThemeProvider";
import { Card, CardContent, CardHeader, InfoState } from "../ui";
import { PageScaffold } from "./PageScaffold";
import styles from "./SettingsPage.module.css";

const THEME_LABEL_KEYS: Record<ThemePreference, "theme.light" | "theme.dark" | "theme.system" | "theme.ocean" | "theme.freshwater" | "theme.highContrast"> = {
  light: "theme.light",
  dark: "theme.dark",
  system: "theme.system",
  ocean: "theme.ocean",
  freshwater: "theme.freshwater",
  "high-contrast": "theme.highContrast",
};

export default function SettingsPage() {
  const { t, locale, setLocale } = useTranslation();
  const { preference, setPreference } = useTheme();

  return (
    <PageScaffold
      testId="page-settings"
      eyebrow={t("app.eyebrow")}
      title={t("page.settings.title")}
      description={t("page.settings.description")}
    >
      <Card>
        <CardHeader title={t("page.settings.language.title")} description={t("page.settings.language.body")} />
        <CardContent>
          <div className={styles.field}>
            <label htmlFor="settings-language-select" className={styles.label}>
              {t("app.languageLabel")}
            </label>
            <select
              id="settings-language-select"
              className={styles.select}
              data-testid="settings-language-select"
              value={locale}
              onChange={(event) => setLocale(event.target.value as Locale)}
            >
              {LANGUAGE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader title={t("page.settings.theme.title")} description={t("page.settings.theme.body")} />
        <CardContent>
          <div className={styles.field}>
            <label htmlFor="settings-theme-select" className={styles.label}>
              {t("app.themeLabel")}
            </label>
            <select
              id="settings-theme-select"
              className={styles.select}
              data-testid="settings-theme-select"
              value={preference}
              onChange={(event) => setPreference(event.target.value as ThemePreference)}
            >
              {THEME_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {t(THEME_LABEL_KEYS[option.value])}
                </option>
              ))}
            </select>
          </div>
        </CardContent>
      </Card>

      <InfoState title={t("page.settings.note.noAccount")} />
    </PageScaffold>
  );
}

