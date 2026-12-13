import { parseHealthResponse, type HealthResponse } from "../lib/health";

export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL ?? "http://127.0.0.1:8000"
).replace(/\/$/, "");

export async function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  const response = await fetch(`${API_BASE_URL}/api/v1/health`, {
    method: "GET",
    headers: { Accept: "application/json" },
    signal,
  });

  if (!response.ok) {
    throw new Error(`Local API returned HTTP ${response.status}.`);
  }

  const payload: unknown = await response.json();
  const health = parseHealthResponse(payload);

  if (health === null) {
    throw new Error("Local API returned an unexpected health response.");
  }

  return health;
}
