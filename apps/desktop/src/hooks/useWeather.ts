import { useEffect, useState } from "react";

import { fetchWeather } from "../api/client";
import type { WeatherResponse } from "../lib/weather";

/** The provider updates about every 10 minutes; the backend caches for 10. */
export const WEATHER_POLL_INTERVAL_MS = 300000;
export const WEATHER_REQUEST_TIMEOUT_MS = 8000;

export type WeatherViewState =
  | { status: "loading"; data: WeatherResponse | null; error: null }
  | { status: "ok"; data: WeatherResponse; error: null }
  | { status: "error"; data: WeatherResponse | null; error: string };

/**
 * Poll the weather context endpoint. A failed poll keeps the last validated
 * payload visible but marks the request as failed. It never invents weather or
 * freshness.
 */
export function useWeather(): WeatherViewState {
  const [state, setState] = useState<WeatherViewState>({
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
        WEATHER_REQUEST_TIMEOUT_MS,
      );

      try {
        const data = await fetchWeather(undefined, controller.signal);
        if (!cancelled) {
          setState({ status: "ok", data, error: null });
        }
      } catch (error: unknown) {
        if (cancelled) {
          return;
        }
        const message = controller.signal.aborted
          ? "The local API did not respond within 8 seconds."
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
    }, WEATHER_POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, []);

  return state;
}
