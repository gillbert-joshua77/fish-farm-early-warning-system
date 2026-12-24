const { createRequire } = require("node:module");
const localRequire = createRequire(__filename);

try {
  const en = localRequire("../apps/desktop/src/i18n/messages/en.ts").en;
  const gu = localRequire("../apps/desktop/src/i18n/messages/gu.ts").gu;
  const ta = localRequire("../apps/desktop/src/i18n/messages/ta.ts").ta;

  const enKeys = Object.keys(en);
  const guKeys = Object.keys(gu);
  const taKeys = Object.keys(ta);

  if (enKeys.length !== guKeys.length) {
    throw new Error("gu key count mismatch: " + guKeys.length + " vs " + enKeys.length);
  }
  if (enKeys.length !== taKeys.length) {
    throw new Error("ta key count mismatch: " + taKeys.length + " vs " + enKeys.length);
  }

  for (const key of enKeys) {
    if (!(key in gu)) throw new Error("gu missing " + key);
    if (!(key in ta)) throw new Error("ta missing " + key);
    if (gu[key] === "") throw new Error("gu[" + key + "] empty");
    if (ta[key] === "") throw new Error("ta[" + key + "] empty");
  }

  // gu mirrors en exactly (374 keys, same order, same values).
  for (const key of enKeys) {
    if (gu[key] !== en[key]) {
      throw new Error("gu[" + key + "] differs from en");
    }
  }

  // Spot-check the canonical scenario.* keys the acceptance checklist cares about.
  const checks = [
    ["scenario.kicker", "Scenario visual context (illustrative only)"],
    ["scenario.banner", "SIMULATED SCENARIO — VISUAL CONTEXT ONLY"],
    ["scenario.title", "Scenario visual context"],
    ["scenario.description", "Choose an illustrative weather or climate scenario context to help an expo visitor understand the kind of external context a fish-farm operator may consider. This is a visual-context-only view. It does not change measured pond readings, forecasts, alerts or biological calculations."],
    ["scenario.selectorLabel", "Scenario visual context selector"],
    ["scenario.clearLabel", "Clear scenario / Return to normal view"],
    ["scenario.clearHint", "Clearing the scenario returns to the neutral no-selection view. The selection is local presentation only and is not saved."],
    ["scenario.noSelection.title", "No scenario selected"],
    ["scenario.noSelection.body", "No scenario is selected. This is a neutral default view. It does not verify normal pond conditions."],
    ["scenario.notLiveNote", "This selected scenario is a visual-context illustration only. It does not alter measured pond readings, forecasts, alerts, or biological calculations."],
    ["scenario.notImplicationNote", "This visual does not imply that all six scenarios are occurring now."],
    ["scenario.noWeatherCall", "This scenario selector does not call the live weather provider and does not mix scenario context with current or forecast weather."],
    ["scenario.replaySeparate", "Scenario context is kept separate from historical replay. If replay is active, the scenario selector is hidden so replay is not shown with a scenario that could look like historical weather."],
    ["scenario.heavyRain.label", "Heavy rain / rainfall event"],
    ["scenario.heavyRain.cue", "Illustrative rainfall-context visual"],
    ["scenario.heavyRain.explanation", "An illustrative rainfall-context visual. Rainfall can be relevant to runoff and pond-level management, but this visual is not a rainfall measurement and does not imply a measured pond response."],
    ["scenario.extremeHeat.label", "Extreme heat / heatwave"],
    ["scenario.extremeHeat.cue", "Illustrative heat-context visual"],
    ["scenario.extremeHeat.explanation", "An illustrative heat-context visual. It is not a pond-temperature reading or a prediction of dissolved oxygen."],
    ["scenario.cloudy.label", "Cloudy / low-sunlight period"],
    ["scenario.cloudy.cue", "Illustrative low-sunlight visual"],
    ["scenario.cloudy.explanation", "An illustrative low-sunlight visual. It is not a measured cloud observation or a prediction of photosynthesis, dissolved oxygen, or pond chemistry."],
    ["scenario.elNino.label", "El Niño"],
    ["scenario.elNino.cue", "Climate-pattern context visual"],
    ["scenario.elNino.explanation", "A climate-pattern context visual. El Niño is a large-scale climate pattern. Effects differ by region and season; it is not a local weather observation or a local forecast."],
    ["scenario.laNina.label", "La Niña"],
    ["scenario.laNina.cue", "Climate-pattern context visual"],
    ["scenario.laNina.explanation", "A climate-pattern context visual. La Niña is a large-scale climate pattern. Effects differ by region and season; it is not a local weather observation or a local forecast."],
    ["scenario.cyclone.label", "Cyclone / severe storm"],
    ["scenario.cyclone.cue", "Illustrative severe-storm context visual only"],
    ["scenario.cyclone.explanation", "An illustrative severe-storm context visual only. It is not an active cyclone alert, a location-specific warning, or a forecast. No active-event status is shown."],
  ];

  for (const [key, expected] of checks) {
    if (expected !== "" && en[key] !== expected) {
      throw new Error("en[" + key + "] does not match expected check value");
    }
    if (gu[key] !== expected) {
      throw new Error("gu[" + key + "] does not match expected check value");
    }
  }

  console.log("runtime parity check passed");
  console.log("en count:", enKeys.length, "gu count:", guKeys.length, "ta count:", taKeys.length);
  console.log("gu scenario.cyclone.cue:", JSON.stringify(gu["scenario.cyclone.cue"]));
  console.log("en scenario.cyclone.cue:", JSON.stringify(en["scenario.cyclone.cue"]));
  console.log("gu scenario.elNino.explanation:", JSON.stringify(gu["scenario.elNino.explanation"]));
  console.log("en scenario.elNino.explanation:", JSON.stringify(en["scenario.elNino.explanation"]));
  console.log("ta scenario.elNino.explanation present:", ta["scenario.elNino.explanation"] !== undefined && ta["scenario.elNino.explanation"] !== "");

} catch (err) {
  console.error("runtime parity check failed:", err.message || err);
  process.exit(1);
}
