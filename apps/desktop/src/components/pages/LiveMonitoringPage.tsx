import { useState } from "react";

import LiveMonitoringView from "../LivePondPanel";
import ForecastView from "../ForecastPanel";
import { useLiveReadings } from "../../hooks/useLiveReadings";
import { useLiveForecasts, type ForecastViewState } from "../../hooks/useLiveForecasts";
import type { ForecastHorizon } from "../../lib/forecasts";
import { useTranslation } from "../../i18n/useTranslation";
import { PageScaffold } from "./PageScaffold";

export default function LiveMonitoringPage() {
  const { t } = useTranslation();
  const state = useLiveReadings();
  const [horizonHours, setHorizonHours] = useState<ForecastHorizon>(12);
  const forecastState = useLiveForecasts(horizonHours);

  const viewState: ForecastViewState =
    forecastState.data !== null && forecastState.data.horizon_hours !== horizonHours
      ? { status: "loading", data: null, error: null }
      : forecastState;

  return (
    <PageScaffold
      testId="page-live"
      eyebrow={t("live.kicker")}
      title={t("page.live.title")}
      description={t("page.live.description")}
    >
      <LiveMonitoringView state={state} />
      <ForecastView
        state={viewState}
        horizonHours={horizonHours}
        onHorizonChange={setHorizonHours}
      />
    </PageScaffold>
  );
}
