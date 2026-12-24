import LiveMonitoringView from "../LivePondPanel";
import { useLiveReadings } from "../../hooks/useLiveReadings";
import { useTranslation } from "../../i18n/useTranslation";
import { PageScaffold } from "./PageScaffold";

export default function LiveMonitoringPage() {
  const { t } = useTranslation();
  const state = useLiveReadings();

  return (
    <PageScaffold
      testId="page-live"
      eyebrow={t("live.kicker")}
      title={t("page.live.title")}
      description={t("page.live.description")}
    >
      <LiveMonitoringView state={state} />
    </PageScaffold>
  );
}
