import { gu } from "../apps/desktop/src/i18n/messages/gu";
import type { TranslationKey } from "../apps/desktop/src/i18n/messages/en";

// Arrow-function unit test that forces the compiler to check the gu literal shape
// against TranslationKey without constructing a 374-key Record literal.
const _check = (g: TranslationKey) => g;
const _g = _check(gu);

export {};
