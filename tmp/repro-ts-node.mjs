import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const gu = require("../apps/desktop/src/i18n/messages/gu.ts").gu;
console.log("gu keys:", Object.keys(gu).length);
console.log("scenario.cyclone.cue:", gu["scenario.cyclone.cue"]);
