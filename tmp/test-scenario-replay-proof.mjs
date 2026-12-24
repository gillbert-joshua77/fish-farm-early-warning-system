// Scenario selector correctness checker (A5-MVP-03).
// We deliberately do NOT import React, ReactDOM, the WeatherAPI client, the pond
// stream, the replay module, the forecast module, or the A4 alert module. Those
// are the boundaries we must protect, so we verify them by inspecting the
// translated strings and the declared behaviour only, not by running app code.

import { readFileSync } from "node:fs";

const enRaw = readFileSync("apps/desktop/src/i18n/messages/en.ts", "utf8");

const EN = {};
let currentKey = "";
let rawSegment = "";
let inString = false;
let escaped = false;

for (let i = 0; i < enRaw.length; i++) {
  const ch = enRaw[i];
  const next = enRaw[i + 1] ?? "";

  if (!inString) {
    if (ch === '"') {
      inString = true;
      escaped = false;
      rawSegment = "";
    } else {
      rawSegment = "";
    }
    continue;
  }

  if (escaped) {
    rawSegment += ch;
    escaped = false;
    continue;
  }

  if (ch === "\\") {
    escaped = true;
    rawSegment += ch;
    continue;
  }

  if (ch === '"') {
    inString = false;
    if (!currentKey) {
      currentKey = rawSegment;
    } else {
      EN[currentKey] = rawSegment;
      currentKey = "";
    }
    rawSegment = "";
    continue;
  }

  rawSegment += ch;
}

const scenarioOptions = ["heavyRain", "extremeHeat", "cloudy", "elNino", "laNina", "cyclone"];

function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    throw new Error(message);
  }
}

function includes(hay, needle, message) {
  const hayLower = typeof hay === "string" ? hay.toLowerCase() : "";
  const needleLower = typeof needle === "string" ? needle.toLowerCase() : "";
  assert(hayLower.includes(needleLower), message);
}

function notIncludes(hay, needle, message) {
  const hayLower = typeof hay === "string" ? hay.toLowerCase() : "";
  const needleLower = typeof needle === "string" ? needle.toLowerCase() : "";
  assert(!hayLower.includes(needleLower), message);
}

function get(key) {
  return EN[key] ?? "";
}

// 1. Exactly six approved options.
const seen = new Set(scenarioOptions);
assert(seen.size === 6, "scenario options must be exactly six");
for (const key of scenarioOptions) {
  assert(get(`scenario.${key}.label`) !== undefined && get(`scenario.${key}.label`) !== "", `missing label for ${key}`);
  assert(get(`scenario.${key}.explanation`) !== undefined && get(`scenario.${key}.explanation`) !== "", `missing explanation for ${key}`);
}

// 2. Labels match approved names.
includes(get("scenario.heavyRain.label"), "Heavy rain", "heavyRain label");
includes(get("scenario.heavyRain.label"), "rainfall event", "heavyRain label");
includes(get("scenario.extremeHeat.label"), "Extreme heat", "extremeHeat label");
includes(get("scenario.extremeHeat.label"), "heatwave", "extremeHeat label");
includes(get("scenario.cloudy.label"), "Cloudy", "cloudy label");
includes(get("scenario.cloudy.label"), "low-sunlight", "cloudy label");
includes(get("scenario.elNino.label"), "El Niño", "elNino label");
includes(get("scenario.laNina.label"), "La Niña", "laNina label");
includes(get("scenario.cyclone.label"), "Cyclone", "cyclone label");
includes(get("scenario.cyclone.label"), "severe storm", "cyclone label");

// 3. Explanations use the exact EN wording for el Nino / La Nina / cyclone.
const elNinoExplanation = get("scenario.elNino.explanation");
includes(elNinoExplanation, "climate pattern", "elNino explanation: climate pattern");
includes(elNinoExplanation, "not a local weather observation", "elNino explanation: not a local weather observation");
includes(elNinoExplanation, "local forecast", "elNino explanation: not a local forecast");
includes(elNinoExplanation, "differ by region and season", "elNino explanation: differ by region and season");

const laNinaExplanation = get("scenario.laNina.explanation");
includes(laNinaExplanation, "climate pattern", "laNina explanation: climate pattern");
includes(laNinaExplanation, "not a local weather observation", "laNina explanation: not a local weather observation");
includes(laNinaExplanation, "local forecast", "laNina explanation: not a local forecast");
includes(laNinaExplanation, "differ by region and season", "laNina explanation: differ by region and season");

const cycloneExplanation = get("scenario.cyclone.explanation");
includes(cycloneExplanation, "severe-storm", "cyclone explanation: severe-storm");
includes(cycloneExplanation, "not an active cyclone alert", "cyclone explanation: not an active cyclone alert");
includes(cycloneExplanation, "location-specific warning", "cyclone explanation: not a location-specific warning");
includes(cycloneExplanation, "forecast", "cyclone explanation: not a forecast");
includes(cycloneExplanation, "no active-event status", "cyclone explanation: no active-event status");

// 4. Persistent SIMULATED banner wording.
const banner = get("scenario.banner");
includes(banner, "SIMULATED SCENARIO", "banner contains SIMULATED SCENARIO");
includes(banner, "VISUAL CONTEXT ONLY", "banner contains VISUAL CONTEXT ONLY");

// 5. No-default-selection wording and visual-separation disclaimers.
includes(get("scenario.noSelection.title"), "No scenario selected", "no-selection title");
includes(get("scenario.noSelection.body"), "does not verify normal pond conditions", "no-selection body");
includes(get("scenario.replaySeparate"), "Scenario context is kept separate from historical replay", "replay separation");
includes(get("scenario.noWeatherCall"), "This scenario selector does not call the live weather provider", "no weather call");
includes(get("scenario.notLiveNote"), "does not alter measured pond readings", "not-live note");

// 6. Scenario wording does not leak into live weather keys.
const liveKeys = ["weather.banner.live", "weather.banner.stale", "weather.provider.demo", "weather.configured.yes", "weather.configured.no"];
for (const k of liveKeys) {
  assert(EN[k] !== undefined, `live weather key missing: ${k}`);
  notIncludes(EN[k], "SIMULATED SCENARIO", `live key ${k} must not mention scenario banner`);
  notIncludes(EN[k], "VISUAL CONTEXT ONLY", `live key ${k} must not mention visual context only`);
}

// 7. Six scenarios are declared and no extra scenario ids appear in the EN dict.
const declaredScenarioKeys = Object.keys(EN).filter((k) => k.startsWith("scenario."));
const knownSuffixes = new Set([
  "kicker", "title", "description", "noSelection.title", "noSelection.body",
  "selectorLabel", "clearLabel", "clearHint", "banner", "notLiveNote",
  "notImplicationNote", "noWeatherCall", "replaySeparate"
]);
assert(declaredScenarioKeys.length === 31, `expected exactly 31 scenario.* keys in en.ts, got ${declaredScenarioKeys.length}`);
for (const key of declaredScenarioKeys) {
  const suffix = key.slice("scenario.".length);
  const valid = scenarioOptions.some((opt) => suffix.startsWith(`${opt}.`)) || knownSuffixes.has(suffix);
  assert(valid, `unknown scenario.* key in en.ts: ${key}`);
}

console.log("scenario replay-proof checker: all assertions passed");
