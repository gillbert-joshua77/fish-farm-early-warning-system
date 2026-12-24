import { describe, it, expect } from "vitest";
import ScenarioContextSelector, { scenarioOptions } from "../apps/desktop/src/components/ScenarioContextSelector.tsx";
import { renderToStaticMarkup } from "react-dom/server";

function t(key) {
  const en = require("../apps/desktop/src/i18n/messages/en.ts").en;
  return en[key] ?? key;
}

describe("ScenarioContextSelector i18n/messages parity", () => {
  it("declares exactly six scenario options with the expected labels", () => {
    expect(scenarioOptions).toHaveLength(6);
    const labels = scenarioOptions.map((o) => o.label);
    expect(labels).toContain(t("scenario.heavyRain.label"));
    expect(labels).toContain(t("scenario.extremeHeat.label"));
    expect(labels).toContain(t("scenario.cloudy.label"));
    expect(labels).toContain(t("scenario.elNino.label"));
    expect(labels).toContain(t("scenario.laNina.label"));
    expect(labels).toContain(t("scenario.cyclone.label"));
  });

  it("renders the SIMULATED SCENARIO banner when a scenario is selected", () => {
    const html = renderToStaticMarkup(
      ScenarioContextSelector({
        selected: scenarioOptions[0],
        onScenarioChange: () => {},
        t,
        hide: false,
      })
    );
    expect(html).toContain(t("scenario.banner"));
  });

  it("renders the no-selection view when selected is null", () => {
    const html = renderToStaticMarkup(
      ScenarioContextSelector({
        selected: null,
        onScenarioChange: () => {},
        t,
        hide: false,
      })
    );
    expect(html).toContain(t("scenario.noSelection.title"));
  });

  it("renders the clear row with the clear label and hint", () => {
    const html = renderToStaticMarkup(
      ScenarioContextSelector({
        selected: scenarioOptions[0],
        onScenarioChange: () => {},
        t,
        hide: false,
      })
    );
    expect(html).toContain(t("scenario.clearLabel"));
    expect(html).toContain(t("scenario.clearHint"));
  });
});
