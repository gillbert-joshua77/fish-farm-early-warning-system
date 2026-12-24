import type { TranslationKey } from "../apps/desktop/src/i18n/messages/en";
import { gu } from "../apps/desktop/src/i18n/messages/gu";
import { ta } from "../apps/desktop/src/i18n/messages/ta";
import type { Dictionaries, PartialMessages, TranslationKey as TK } from "../apps/desktop/src/i18n/types";

const _gu: Record<TK, string> = gu as unknown as Record<TK, string>;
const _ta: Record<TK, string> = ta as unknown as Record<TK, string>;
const _d: Dictionaries = { en: {} as PartialMessages, gu: gu as PartialMessages, ta: ta as PartialMessages };

export {};
