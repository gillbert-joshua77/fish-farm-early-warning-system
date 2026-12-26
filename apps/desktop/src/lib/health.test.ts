import { describe, expect, it } from "vitest";

import { parseHealthResponse } from "./health";

describe("parseHealthResponse", () => {
  it("accepts the API health contract", () => {
    expect(
      parseHealthResponse({ status: "ok", service: "Fish Farm API", version: "0.1.0" }),
    ).toEqual({ status: "ok", service: "Fish Farm API", version: "0.1.0", mode: "normal" });
    expect(
      parseHealthResponse({ status: "ok", service: "Fish Farm API", version: "0.1.0", mode: "demo" }),
    ).toEqual({ status: "ok", service: "Fish Farm API", version: "0.1.0", mode: "demo" });
  });

  it("rejects a non-ok or malformed payload", () => {
    expect(parseHealthResponse({ status: "degraded", service: "x", version: "1" })).toBeNull();
    expect(parseHealthResponse({ status: "ok", service: "", version: "1" })).toBeNull();
    expect(parseHealthResponse(null)).toBeNull();
  });
});
