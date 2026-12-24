import { useTranslation } from "../../i18n/useTranslation";
import { PageScaffold, PlaceholderPanel } from "./PageScaffold";

export default function OverviewPage() {
  const { t } = useTranslation();
  return (
    <PageScaffold
      testId="page-overview"
      eyebrow={t("app.eyebrow")}
      title={t("page.overview.title")}
      description={t("page.overview.description")}
    >
      <PlaceholderPanel
        testId="overview-not-implemented"
        tone="empty"
        title={t("page.overview.notImplemented.title")}
        body={t("page.overview.notImplemented.body")}
      />
      <PlaceholderPanel
        testId="overview-historical-available"
        tone="info"
        title={t("page.overview.historicalCard.title")}
        body={t("page.overview.historicalCard.body")}
      />
    </PageScaffold>
  );
}
