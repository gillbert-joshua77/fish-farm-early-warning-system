import { useEffect, useState } from "react";

import { fetchLiveReadings } from "../api/client";
import type { LiveReadingsResponse } from "../lib/liveMonitoring";

export const LIVE_POLL_INTERVAL_MS = 5000;
export const LIVE_REQUEST_TIMEOUT_MS = 4000;

export type LiveViewState =
  | { status: "loading"; data: LiveReadingsResponse | null; error: null }
  | { status: "ok"; data: LiveReadingsResponse; error: null }
  | { status: "error"; data: LiveReadingsResponse | null; error: string };

/**
 * Poll the live demo endpoint. A failed poll keeps the last validated data
 * visible but marks the connection as failed; it never invents freshness.
 */
export function useLiveReadings(): LiveViewState {
  const [state, setState] = useState<LiveViewState>({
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
        LIVE_REQUEST_TIMEOUT_MS,
      );

      try {
        const data = await fetchLiveReadings(controller.signal);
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
    }, LIVE_POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, []);

  return state;
}
