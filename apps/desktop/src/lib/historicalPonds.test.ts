import { describe, expect, it } from "vitest";

import {
  HISTORICAL_POND_IDS,
  HISTORICAL_PONDS,
  historicalPonds,
  historicalPondIds,
  verifiedHistoricalPonds,
  verifiedPondIds,
} from "./historicalPonds";

describe("historicalPonds", () => {
  it("exposes a non-empty shared list", () => {
    expect(Array.isArray(HISTORICAL_PONDS)).toBe(true);
    expect(HISTORICAL_PONDS.length).toBe(17);
  });

  it("has unique pond IDs", () => {
    const ids = HISTORICAL_PONDS.map((pond) => pond.pondId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("has non-empty display labels", () => {
    for (const pond of HISTORICAL_PONDS) {
      expect(typeof pond.label).toBe("string");
      expect(pond.label.length).toBeGreaterThan(0);
    }
  });

  it("passes the actual pond ID through every alias field", () => {
    for (const pond of HISTORICAL_PONDS) {
      expect(pond.id).toBe(pond.pondId);
      expect(pond.value).toBe(pond.pondId);
      expect(pond.pond_id).toBe(pond.pondId);
    }
  });

  it("aliases reference the same list", () => {
    expect(historicalPonds).toBe(HISTORICAL_PONDS);
    expect(verifiedHistoricalPonds).toBe(HISTORICAL_PONDS);
  });

  it("flat ID list matches the shared list", () => {
    expect(HISTORICAL_POND_IDS).toHaveLength(HISTORICAL_PONDS.length);
    expect(new Set(HISTORICAL_POND_IDS).size).toBe(HISTORICAL_POND_IDS.length);
    expect(historicalPondIds).toBe(HISTORICAL_POND_IDS);
    expect(verifiedPondIds).toBe(HISTORICAL_POND_IDS);
  });
});
