const en = require("../apps/desktop/src/i18n/messages/en.ts").en;
const ta = require("../apps/desktop/src/i18n/messages/ta.ts").ta;
const gu = require("../apps/desktop/src/i18n/messages/gu.ts").gu;

const scenarioKeys = Object.keys(en).filter((k) => k.startsWith("scenario."));
console.log("scenario keys count:", scenarioKeys.length);
console.log("ta empty scenario:", scenarioKeys.filter((k) => ta[k] === "").join(", ") || "none");
console.log("gu empty scenario:", scenarioKeys.filter((k) => gu[k] === "").join(", ") || "none");
console.log("ta scenario keys:", Object.keys(ta).filter((k) => k.startsWith("scenario.")).length);
console.log("gu scenario keys:", Object.keys(gu).filter((k) => k.startsWith("scenario.")).length);
