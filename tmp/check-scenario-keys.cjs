const en = require("../apps/desktop/src/i18n/messages/en.ts").en;
const keys = Object.keys(en).filter((k) => k.startsWith("scenario.")).sort();
console.log("scenario keys in en (" + keys.length + "):");
keys.forEach((k) => console.log(k, "=>", JSON.stringify(en[k])));
console.log("ALL_SCENARIO_KEYS = " + JSON.stringify(keys));
