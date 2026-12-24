import type { TranslationKey } from "./messages/en";
import { gu } from "./messages/gu";
import { ta } from "./messages/ta";
import type { Dictionaries, PartialMessages } from "./types";

const _guCheck: typeof gu = gu;
const _taCheck: typeof ta = ta;
const _dCheck: Dictionaries = { en: {} as PartialMessages, gu: gu as PartialMessages, ta: ta as PartialMessages };

export {};