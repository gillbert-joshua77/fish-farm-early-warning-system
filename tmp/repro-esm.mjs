import { gu } from "../apps/desktop/src/i18n/messages/gu.js";
import type { TranslationKey } from "../apps/desktop/src/i18n/messages/en.js";

const _g: TranslationKey = gu;

console.log("gu keys:", Object.keys(gu).length);
console.log("scenario.cyclone.cue:", gu["scenario.cyclone.cue"]);
