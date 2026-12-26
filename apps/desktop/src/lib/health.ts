export type HealthResponse = {
  status: "ok";
  service: string;
  version: string;
  mode: "demo" | "normal";
};

export type HealthState =
  | { phase: "checking" }
  | { phase: "connected"; data: HealthResponse; checkedAt: string }
  | { phase: "unavailable"; message: string; checkedAt: string };

export function parseHealthResponse(value: unknown): HealthResponse | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }

  const candidate = value as Record<string, unknown>;

  if (
    candidate.status !== "ok" ||
    typeof candidate.service !== "string" ||
    candidate.service.length === 0 ||
    typeof candidate.version !== "string" ||
    candidate.version.length === 0
  ) {
    return null;
  }

  const mode = candidate.mode === "demo" ? "demo" : "normal";

  return {
    status: "ok",
    service: candidate.service,
    version: candidate.version,
    mode,
  };
}
