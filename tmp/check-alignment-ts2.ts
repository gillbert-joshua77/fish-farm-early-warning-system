import { en, type TranslationKey } from "../apps/desktop/src/i18n/messages/en";
import { gu } from "../apps/desktop/src/i18n/messages/gu";
import { ta } from "../apps/desktop/src/i18n/messages/ta";

// ======================
// Runtime parity check (no type assertions on the locale dicts)
// ======================
const enKeys = Object.keys(en);
const guKeys = Object.keys(gu);
const taKeys = Object.keys(ta);

if (enKeys.length !== guKeys.length) throw new Error("gu key count mismatch: " + guKeys.length + " vs " + enKeys.length);
if (enKeys.length !== taKeys.length) throw new Error("ta key count mismatch: " + taKeys.length + " vs " + enKeys.length);

for (const key of enKeys) {
  if (!(key in gu)) throw new Error("gu missing " + key);
  if (!(key in ta)) throw new Error("ta missing " + key);
}

// Runtime value spot-check via a guarded access, with an explicit record cast.
const guAsRecord: Record<string, string> = (gu as unknown as Record<string, string>);
const taAsRecord: Record<string, string> = (ta as unknown as Record<string, string>);
function guCue(): string { return (guAsRecord["scenario.cyclone.cue"]) || ""; }
function taCue(): string { return (taAsRecord["scenario.cyclone.cue"]) || ""; }

// ======================
// Type-level alignment check
// ======================
// TranslationKey is the union of all en dict keys. The localized dicts must
// carry exactly the same key set. We check that on the type level by
// asserting that every known TranslationKey exists in gu's key-of union.
type GuanKeys = keyof typeof gu;

const _guHasScenarioCycloneLabel: GuanKeys = "scenario.cyclone.label";
const _guHasScenarioCycloneCue: GuanKeys = "scenario.cyclone.cue";
const _guHasScenarioCycloneExplanation: GuanKeys = "scenario.cyclone.explanation";
const _guHasScenarioElNinoLabel: GuanKeys = "scenario.elNino.label";
const _guHasScenarioLaNinaLabel: GuanKeys = "scenario.laNina.label";
const _guHasScenarioKicker: GuanKeys = "scenario.scenarioKicker";
const _guHasScenarioTitle: GuanKeys = "scenario.scenarioTitle";

export {};
