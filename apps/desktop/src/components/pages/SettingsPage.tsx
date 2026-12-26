import { useTranslation } from "../../i18n/useTranslation";
import { THEME_OPTIONS, type ThemePreference } from "../../lib/settings";
import { useTheme } from "../../theme/ThemeProvider";
import { Card, CardContent, CardHeader, InfoState } from "../ui";
import { PageScaffold } from "./PageScaffold";
import styles from "./SettingsPage.module.css";

const THEME_LABEL_KEYS: Record<ThemePreference, "theme.light" | "theme.dark"> = {
  light: "theme.light",
  dark: "theme.dark",
};

export default function SettingsPage() {
  const { t } = useTranslation();
  const { preference, setPreference } = useTheme();

  return (
    <PageScaffold
      testId="page-settings"
      eyebrow={t("app.eyebrow")}
      title={t("page.settings.title")}
      description={t("page.settings.description")}
    >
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