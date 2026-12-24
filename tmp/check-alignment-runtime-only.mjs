import { en } from "../apps/desktop/src/i18n/messages/en.js";
import { gu } from "../apps/desktop/src/i18n/messages/gu.js";
import { ta } from "../apps/desktop/src/i18n/messages/ta.js";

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
}

// Scenario wording spot-check
const checks = [
  ["scenario.cyclone.cue", "Illustrative severe-storm context visual only"],
  ["scenario.cyclone.label", "Cyclone / severe storm"],
  ["scenario.cyclone.explanation", "Illustrative visual context only. This is not a local weather observation, a local forecast, an active cyclone alert, a location-specific warning, or a forecast. No active-event status is shown. It is a generic, illustrative scenario visual for a hypothetical cyclone or severe-storm situation. Always rely on official weather services for live, location-specific information."],
  ["scenario.elNino.label", "El Niño (climate pattern)"],
  ["scenario.elNino.cue", "Illustrative climate-pattern context visual only"],
  ["scenario.elNino.explanation", "Illustrative visual context only. This is not a local weather observation or a local forecast. El Niño is a large-scale climate pattern that changes the chances of certain temperature and rainfall patterns across regions and seasons. Effects differ by region and season."],
  ["scenario.laNina.label", "La Niña (climate pattern)"],
  ["scenario.laNina.cue", "Illustrative climate-pattern context visual only"],
  ["scenario.laNina.explanation", "Illustrative visual context only. This is not a local weather observation or a local forecast. La Niña is a large-scale climate pattern that changes the chances of certain temperature and rainfall patterns across regions and seasons. Effects differ by region and season."],
  ["scenario.scenarioKicker", "SIMULATED SCENARIO — VISUAL CONTEXT ONLY"],
  ["scenario.scenarioTitle", "Visual context scenario"],
  ["scenario.scenarioDescription", "Choose an illustrative scenario to change the visual context. This does not change any measured value, forecast, alert, or local live weather."],
  ["scenario.clearLabel", "Clear scenario"],
  ["scenario.clearHint", "Returns to the neutral, un-themed view."],
  ["scenario.noSelection", "No scenario selected"],
  ["scenario.noSelectionNote", "The weather panel shows the current local live weather, read-only historical preview, and any enabled forecast. No scenario is active."],
  ["scenario.heavyRain.label", "Heavy rain / rainfall event"],
  ["scenario.heavyRain.description", "Illustrative heavy-rainfall visual context. This does not change any measured water-quality value, live local weather, forecast, or alert."],
  ["scenario.extremeHeat.label", "Extreme heat / heatwave"],
  ["scenario.extremeHeat.description", "Illustrative extreme-heat visual context. This does not change any measured water-quality value, live local weather, forecast, or alert."],
  ["scenario.cloudyLowSun.label", "Cloudy / low-sunlight period"],
  ["scenario.cloudyLowSun.description", "Illustrative cloudy, low-sunlight visual context. This does not change any measured water-quality value, live local weather, forecast, or alert."],
];

for (const [key, expected] of checks) {
  if (en[key] !== expected) throw new Error("en[" + key + "] mismatch");
  if (gu[key] === undefined) throw new Error("gu missing " + key);
  if (ta[key] === undefined) throw new Error("ta missing " + key);
}

console.log("runtime parity OK");
console.log("en count:", enKeys.length, "gu count:", guKeys.length, "ta count:", taKeys.length);
console.log("gu scenario.cyclone.cue:", JSON.stringify(gu["scenario.cyclone.cue"]));
console.log("en scenario.cyclone.cue:", JSON.stringify(en["scenario.cyclone.cue"]));
