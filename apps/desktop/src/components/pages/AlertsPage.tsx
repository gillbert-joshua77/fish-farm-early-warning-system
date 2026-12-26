import { useTranslation } from "../../i18n/useTranslation";
import { PageScaffold, PlaceholderPanel, RuleList } from "./PageScaffold";

export default function AlertsPage() {
  const { t } = useTranslation();
  return (
    <PageScaffold
      testId="page-alerts"
      eyebrow={t("app.eyebrow")}
      title={t("page.alerts.title")}
      description={t("page.alerts.description")}
    >
      <PlaceholderPanel
        testId="alerts-not-implemented"
        tone="empty"
        title={t("page.alerts.notImplemented.title")}
        body={t("page.alerts.notImplemented.body")}
      >
        <RuleList
          testId="alerts-rules"
          items={[
            t("page.alerts.rule.noLiveFeed"),
            t("page.alerts.rule.historicalOnly"),
          ]}
        />
      </PlaceholderPanel>
    </PageScaffold>
  );
}
