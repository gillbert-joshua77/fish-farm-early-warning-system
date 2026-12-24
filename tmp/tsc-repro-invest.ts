import type { TranslationKey } from "../apps/desktop/src/i18n/messages/en";
import { gu } from "../apps/desktop/src/i18n/messages/gu";

// Force the compiler to materialize the union
type G = typeof gu;
const _u: TranslationKey[] = Object.keys(gu) as TranslationKey[];

export {};
