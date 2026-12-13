import { useCallback, useEffect, useState } from "react";

import { fetchHealth } from "../api/client";
import type { HealthState } from "../lib/health";

const REQUEST_TIMEOUT_MS = 4000;

export function useBackendHealth() {
  const [state, setState] = useState<HealthState>({ phase: "checking" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    fetchHealth(controller.signal)
      .then((data) => {
        if (!cancelled) {
          setState({
            phase: "connected",
            data,
            checkedAt: new Date().toISOString(),
          });
        }
      })
      .catch((error: unknown) => {
        if (cancelled) {
          return;
        }

        const message = controller.signal.aborted
          ? "The local API did not respond within 4 seconds."
          : error instanceof Error
            ? error.message
            : "The local API could not be reached.";

        setState({
          phase: "unavailable",
          message,
          checkedAt: new Date().toISOString(),
        });
      })
      .finally(() => {
        window.clearTimeout(timeoutId);
      });

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [attempt]);

  const retry = useCallback(() => {
    setState({ phase: "checking" });
    setAttempt((current) => current + 1);
  }, []);

  return { state, retry };
}
