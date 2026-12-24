import { describe, it, expect } from "vitest";
import { scenarioOptions } from "../apps/desktop/src/components/ScenarioContextSelector.tsx";
import { renderToStaticMarkup } from "../apps/desktop/node_modules/react-dom/server";

function t(key: string): string {
  const en = require("../apps/desktop/src/i18n/messages/en.ts").en;
  return (en && en[key]) ?? key;
}

const ScenarioContextSelectorModule = require("../apps/desktop/src/components/ScenarioContextSelector.tsx");
const ScenarioContextSelector = ScenarioContextSelectorModule.default ?? ScenarioContextSelectorModule.ScenarioContextSelector;

describe("ScenarioContextSelector i18n/messages parity", () => {
  it("declares exactly six scenario options", () => {
    expect(scenarioOptions).toHaveLength(6);
    expect(scenarioOptions).toContain("heavyRain");
    expect(scenarioOptions).toContain("extremeHeat");
    expect(scenarioOptions).toContain("cloudy");
    expect(scenarioOptions).toContain("elNino");
    expect(scenarioOptions).toContain("laNina");
    expect(scenarioOptions).toContain("cyclone");
  });

  it("renders the SIMULATED SCENARIO banner when a scenario is selected", () => {
    const html = renderToStaticMarkup(
      ScenarioContextSelector({
        selected: "heavyRain",
        onScenarioChange: () => {},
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
        hide: false,
      })
    );
    expect(html).toContain(t("scenario.noSelection.title"));
  });

  it("renders the clear row with the clear label and hint", () => {
    const html = renderToStaticMarkup(
      ScenarioContextSelector({
        selected: "heavyRain",
        onScenarioChange: () => {},
        hide: false,
      })
    );
    expect(html).toContain(t("scenario.clearLabel"));
    expect(html).toContain(t("scenario.clearHint"));
  });
});
