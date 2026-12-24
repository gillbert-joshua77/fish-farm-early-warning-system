// no direct React import; render helpers use JSX
import { renderToStaticMarkup as renderRaw } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { I18nProvider } from "../i18n/I18nProvider";
import { ThemeProvider } from "../theme/ThemeProvider";
import { ScenarioContextSelector, scenarioOptions } from "./ScenarioContextSelector";
import type { Props } from "./ScenarioContextSelector";
import { LANGUAGE_SETTINGS_KEY } from "../i18n/languageState";
import { SETTINGS_VERSION, THEME_SETTINGS_KEY } from "../lib/settings";
import type { Locale } from "../i18n/types";
import { translate } from "../i18n";

function createMemoryStorage(initial?: Record<string, string>): Storage {
  const data = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => { data.delete(key); },
    setItem: (key: string, value: string) => { data.set(key, value); },
  };
}

function renderScenario(props?: Partial<Props>): string {
  const storage = createMemoryStorage({
    [THEME_SETTINGS_KEY]: JSON.stringify({ version: SETTINGS_VERSION, theme: "light" }),
  });
  const node = (
    <ThemeProvider storage={storage} matchMedia={{ matches: false, addEventListener: () => {}, removeEventListener: () => {} }}>
      <I18nProvider storage={storage}>
        <ScenarioContextSelector
          selected={props?.selected ?? null}
          onScenarioChange={props?.onScenarioChange ?? (() => {})}
          hide={props?.hide ?? false}
        />
      </I18nProvider>
    </ThemeProvider>
  );
  return renderRaw(node);
}

function renderScenarioForLocale(locale: Locale): string {
  const storage = createMemoryStorage({
    [LANGUAGE_SETTINGS_KEY]: JSON.stringify({ version: 1, language: locale }),
    [THEME_SETTINGS_KEY]: JSON.stringify({ version: SETTINGS_VERSION, theme: "light" }),
  });
  const node = (
    <ThemeProvider storage={storage} matchMedia={{ matches: false, addEventListener: () => {}, removeEventListener: () => {} }}>
      <I18nProvider storage={storage}>
        <ScenarioContextSelector
          selected={scenarioOptions[0]}
          onScenarioChange={() => {}}
          hide={false}
        />
      </I18nProvider>
    </ThemeProvider>
  );
  return renderRaw(node);
}

afterEach(() => { vi.unstubAllGlobals(); });

describe("ScenarioContextSelector", () => {
  describe("neutral state", () => {
    it("starts with no scenario selected and shows the neutral panel wording", () => {
      const html = renderScenario();
      expect(html).toContain(translate("en", "scenario.noSelection.title"));
      expect(html).toContain(translate("en", "scenario.noSelection.body"));
      expect(html).not.toContain("SIMULATED SCENARIO — VISUAL CONTEXT ONLY");

      // When nothing is selected, the scenario-option labels are still rendered
      // as chip labels; the neutral state should not render any selection
      // content banner.
      for (const option of scenarioOptions) {
        const label = translate("en", `scenario.${option}.label`);
        expect(label).toBeTruthy();
      }
    });

    it("renders scenario chips with aria-pressed=false when no scenario is selected", () => {
      const html = renderScenario();
      for (const option of scenarioOptions) {
        const label = translate("en", `scenario.${option}.label`);
        expect(html).toContain("aria-label=\"Select scenario: " + label);
        expect(html).toContain("aria-pressed=\"false\"");
        expect(html).not.toContain("aria-pressed=\"true\"");
      }
    });
  });

  describe("scenario options", () => {
    it("declares exactly six scenario options", () => {
      expect(scenarioOptions).toHaveLength(6);
    });

    it("renders a labelled chip for each scenario option", () => {
      const html = renderScenario();
      for (const option of scenarioOptions) {
        const label = translate("en", `scenario.${option}.label`);
        expect(html).toContain("aria-label=\"Select scenario: " + label);
        expect(html).toContain(">" + label + "</button>");
      }
    });

    it("renders the six scenario chip options", () => {
      const labels = scenarioOptions;
      expect(labels).toContain("heavyRain");
      expect(labels).toContain("extremeHeat");
      expect(labels).toContain("cloudy");
      expect(labels).toContain("elNino");
      expect(labels).toContain("laNina");
      expect(labels).toContain("cyclone");
    });
  });

  describe("selected scenario", () => {
    it("renders the SIMULATED SCENARIO banner and the clear row for each selected scenario", () => {
      const banner = "SIMULATED SCENARIO — VISUAL CONTEXT ONLY";
      for (const option of scenarioOptions) {
        const html = renderScenario({ selected: option });
        expect(html).toContain(banner);
        expect(html).toContain(translate("en", "scenario.clearLabel"));
        expect(html).toContain(translate("en", "scenario.clearHint"));
      }
    });

    it("renders the selected scenario cue and explanation for each scenario with the correct pressed state", () => {
      for (const option of scenarioOptions) {
        const html = renderScenario({ selected: option });
        const pressedLabel = translate("en", `scenario.${option}.label`);
        expect(html).toContain("aria-pressed=\"true\"");
        expect(html).toContain(">" + pressedLabel + "</button>");
        expect(html).toContain(translate("en", `scenario.${option}.cue`));
        expect(html).toContain(translate("en", `scenario.${option}.explanation`));
        expect(html).toContain(translate("en", "scenario.notLiveNote"));
        expect(html).toContain(translate("en", "scenario.notImplicationNote"));
        expect(html).toContain(translate("en", "scenario.noWeatherCall"));
        expect(html).toContain(translate("en", "scenario.replaySeparate"));
      }
    });

    it("does not show the clear row when no scenario is selected", () => {
      const html = renderScenario();
      expect(html).not.toContain(translate("en", "scenario.clearLabel"));
    });

    it("renders the SIMULATED SCENARIO banner only when a scenario is selected", () => {
      expect(renderScenario({ selected: null })).not.toContain("SIMULATED SCENARIO — VISUAL CONTEXT ONLY");
      for (const option of scenarioOptions) {
        expect(renderScenario({ selected: option })).toContain("SIMULATED SCENARIO — VISUAL CONTEXT ONLY");
      }
    });
  });

  describe("clear / reset", () => {
    it("renders a clear label in the selected view", () => {
      const html = renderScenario({ selected: "cyclone" });
      expect(html).toContain(translate("en", "scenario.clearLabel"));
    });

    it("renders the clear hint in the selected view", () => {
      const html = renderScenario({ selected: "cyclone" });
      expect(html).toContain(translate("en", "scenario.clearHint"));
    });
  });

  describe("localization", () => {
    it("resolves English scenario keys", () => {
      const html = renderScenarioForLocale("en");
      expect(html).toContain(translate("en", "scenario.kicker"));
      expect(html).toContain(translate("en", "scenario.title"));
      expect(html).toContain(translate("en", "scenario.banner"));
      expect(html).toContain(translate("en", "scenario.clearLabel"));
      expect(html).toContain(translate("en", `scenario.${scenarioOptions[0]}.label`));
      expect(html).toContain(translate("en", `scenario.${scenarioOptions[0]}.cue`));
    });

    it("resolves Gujarati scenario keys", () => {
      const html = renderScenarioForLocale("gu");
      expect(html).toContain(translate("gu", "scenario.kicker"));
      expect(html).toContain(translate("gu", "scenario.title"));
      expect(html).toContain(translate("gu", `scenario.${scenarioOptions[0]}.label`));
      expect(html).toContain(translate("gu", "scenario.banner"));
    });

    it("resolves Tamil scenario keys", () => {
      const html = renderScenarioForLocale("ta");
      expect(html).toContain(translate("ta", "scenario.kicker"));
      expect(html).toContain(translate("ta", "scenario.title"));
      expect(html).toContain(translate("ta", `scenario.${scenarioOptions[0]}.label`));
      expect(html).toContain(translate("ta", "scenario.banner"));
    });
  });
});
