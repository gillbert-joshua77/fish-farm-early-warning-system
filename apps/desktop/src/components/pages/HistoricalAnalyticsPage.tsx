import { useTranslation } from "../../i18n/useTranslation";
import AlertSummaryCard from "../AlertSummaryCard";
import WaterQualityPanel from "../WaterQualityPanel";
import { PageScaffold } from "./PageScaffold";

export default function HistoricalAnalyticsPage() {
  const { t } = useTranslation();
  return (
    <PageScaffold
      testId="page-historical"
      eyebrow={t("app.eyebrow")}
      title={t("page.historical.title")}
      description={t("page.historical.description")}
    >
      <WaterQualityPanel />
      <AlertSummaryCard />
    </PageScaffold>
  );
}
