import { useState } from "react";

import ForecastView from "../ForecastPanel";
import { useLiveForecasts, type ForecastViewState } from "../../hooks/useLiveForecasts";
import type { ForecastHorizon } from "../../lib/forecasts";
import { useTranslation } from "../../i18n/useTranslation";
import { PageScaffold } from "./PageScaffold";

export default function ForecastPage() {
  const { t } = useTranslation();
  const [horizonHours, setHorizonHours] = useState<ForecastHorizon>(12);
  const state = useLiveForecasts(horizonHours);

  // Never show a forecast from a different horizon than the selected one.
  const viewState: ForecastViewState =
    state.data !== null && state.data.horizon_hours !== horizonHours
      ? { status: "loading", data: null, error: null }
      : state;

  return (
    <PageScaffold
      testId="page-forecast"
      eyebrow={t("forecast.kicker")}
      title={t("page.forecast.title")}
      description={t("page.forecast.description")}
    >
      <ForecastView
        state={viewState}
        horizonHours={horizonHours}
        onHorizonChange={setHorizonHours}
      />
    </PageScaffold>
  );
}
