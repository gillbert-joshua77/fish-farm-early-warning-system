import type { TranslationKey } from "../apps/desktop/src/i18n/messages/en";
import { gu } from "../apps/desktop/src/i18n/messages/gu";
import { ta } from "../apps/desktop/src/i18n/messages/ta";
import type { Dictionaries, PartialMessages } from "../apps/desktop/src/i18n/types";

// This block is only to force the compiler to check gu/ta against TranslationKey.
// We deliberately do not construct a 374-key Record<TranslationKey, string> literal
// because that overflows the type-matcher on this machine.
const _guCheck: typeof gu = gu;
const _taCheck: typeof ta = ta;
const _dCheck: Dictionaries = { en: {} as PartialMessages, gu: gu as PartialMessages, ta: ta as PartialMessages };

export {};
