import { useEffect, useState } from "react";

import { fetchLiveForecasts } from "../api/client";
import type { ForecastHorizon, ForecastResponse } from "../lib/forecasts";

export const FORECAST_POLL_INTERVAL_MS = 15000;
export const FORECAST_REQUEST_TIMEOUT_MS = 4000;

export type ForecastViewState =
  | { status: "loading"; data: ForecastResponse | null; error: null }
  | { status: "ok"; data: ForecastResponse; error: null }
  | { status: "error"; data: ForecastResponse | null; error: string };

/**
 * Poll the experimental forecast endpoint. A failed poll keeps the last
 * validated forecast visible but marks the request as failed. It never invents
 * a forecast or freshness.
 */
export function useLiveForecasts(horizonHours: ForecastHorizon): ForecastViewState {
  const [state, setState] = useState<ForecastViewState>({
    status: "loading",
    data: null,
    error: null,
  });

  useEffect(() => {
    let cancelled = false;

    const poll = async (): Promise<void> => {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(
        () => controller.abort(),
        FORECAST_REQUEST_TIMEOUT_MS,
      );

      try {
        const data = await fetchLiveForecasts(horizonHours, controller.signal);
        if (!cancelled) {
          setState({ status: "ok", data, error: null });
        }
      } catch (error: unknown) {
        if (cancelled) {
          return;
        }
        const message = controller.signal.aborted
          ? "The local API did not respond within 4 seconds."
          : error instanceof Error && error.message.length > 0
            ? error.message
            : "The local API could not be reached.";
        setState((previous) => ({
          status: "error",
          data: previous.data,
          error: message,
        }));
      } finally {
        window.clearTimeout(timeoutId);
      }
    };

    void poll();
    const intervalId = window.setInterval(() => {
      void poll();
    }, FORECAST_POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [horizonHours]);

  return state;
}
