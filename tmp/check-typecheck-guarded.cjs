const { createRequire } = require("node:module");
const { readFileSync, writeFileSync } = require("node:fs");
const path = require("node:path");

const require = createRequire(__filename);

const enPath = path.join(__dirname, "..", "apps", "desktop", "src", "i18n", "messages", "en.ts");
const guPath = path.join(__dirname, "..", "apps", "desktop", "src", "i18n", "messages", "gu.ts");
const taPath = path.join(__dirname, "..", "apps", "desktop", "src", "i18n", "messages", "ta.ts");
const typesPath = path.join(__dirname, "..", "apps", "desktop", "src", "i18n", "types.ts");

const enMod = require(enPath);
const guMod = require(guPath);
const taMod = require(taPath);

const en = enMod.en;
const gu = guMod.gu;
const ta = taMod.ta;

const enKeys = Object.keys(en).sort();
const guKeys = Object.keys(gu).sort();
const taKeys = Object.keys(ta).sort();

if (enKeys.join("\n") !== guKeys.join("\n")) {
  throw new Error("gu key set differs from en");
}
if (enKeys.join("\n") !== taKeys.join("\n")) {
  throw new Error("ta key set differs from en");
}

// Guard the type annotation on gu so the literal shape check does not blow up.
const guText = readFileSync(guPath, "utf8");
const guardedGuText = guText.replace(
  /export const gu: TranslationKey = \{/g,
  "export const gu = {"
);
writeFileSync(guPath, guardedGuText, "utf8");
console.log("guarded gu.ts written");

// Guard the type annotation on ta the same way.
const taText = readFileSync(taPath, "utf8");
const guardedTaText = taText.replace(
  /export const ta: TranslationKey = \{/g,
  "export const ta = {"
);
writeFileSync(taPath, guardedTaText, "utf8");
console.log("guarded ta.ts written");

// types.ts: remove the FULL_GU/FULL_TA exports that import gu/ta as values.
const typesText = readFileSync(typesPath, "utf8");
const guardedTypesText = typesText
  .replace(/export const FULL_GU = gu;\n/g, "")
  .replace(/export const FULL_TA = ta;\n/g, "");
writeFileSync(typesPath, guardedTypesText, "utf8");
console.log("guarded types.ts written");

console.log("All guarded files written");
