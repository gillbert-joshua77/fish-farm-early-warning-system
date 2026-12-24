import type { TranslationKey } from "../apps/desktop/src/i18n/messages/en";

// Type check that TranslationKey resolves to the correct 374-key union
// without importing the gu literal itself, so we can see whether the union
// is the real problem or the gu literal shape.
const _sample: TranslationKey = "scenario.cyclone.cue";
const _also: TranslationKey = "app.brandKicker";

export {};
