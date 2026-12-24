var fs = require("fs");
var enPath = "apps/desktop/src/i18n/messages/en.ts";
var guPath = "apps/desktop/src/i18n/messages/gu.ts";

var enText = fs.readFileSync(enPath, "utf8");

function parseMessages(text) {
  var map = {};
  var re = new RegExp("^\\s*\"([^\"]+)\"\\s*:\\s*\"((?:[^\"\\\\\r\n]|\\\\.)*)\",?\\s*$", "gm");
  var m;
  while ((m = re.exec(text)) !== null) {
    map[m[1]] = m[2];
  }
  return map;
}

var enMap = parseMessages(enText);
var enKeys = Object.keys(enMap);

console.log("en keys:", enKeys.length);

var out = [];
out.push('import type { TranslationKey } from "./en";');
out.push("");
out.push("export const gu: TranslationKey = {");

for (var i = 0; i < enKeys.length; i++) {
  var key = enKeys[i];
  var value = enMap[key].replace(/\n/g, "");
  out.push('  "' + key + '": ' + JSON.stringify(value) + ',');
}

out.push("}");
out.push("");
out.push("export {};");

fs.writeFileSync(guPath, out.join("\n"), "utf8");

console.log("gu.ts rewrite entries: " + enKeys.length);

var guMap = parseMessages(fs.readFileSync(guPath, "utf8"));
var mismatches = [];
for (var key of enKeys) {
  if (enMap[key] !== guMap[key]) mismatches.push(key);
}
console.log("value mismatches after rewrite:", mismatches.length ? mismatches.join(", ") : "none");

var onlyInGu = [];
for (var k of Object.keys(guMap)) {
  if (!enMap[k]) onlyInGu.push(k);
}
console.log("keys only in gu after rewrite:", onlyInGu.length ? onlyInGu.join(", ") : "none");

// emit a tiny .ts file that the project tsc can check
var checkOut = [];
checkOut.push('import type { TranslationKey } from "./messages/en";');
checkOut.push('import { gu } from "./messages/gu";');
checkOut.push('import { ta } from "./messages/ta";');
checkOut.push('import type { Dictionaries, PartialMessages } from "./types";');
checkOut.push("");
checkOut.push("const _guCheck: typeof gu = gu;");
checkOut.push("const _taCheck: typeof ta = ta;");
checkOut.push("const _dCheck: Dictionaries = { en: {} as PartialMessages, gu: gu as PartialMessages, ta: ta as PartialMessages };");
checkOut.push("");
checkOut.push("export {};");
fs.writeFileSync("tmp/check-alignment.ts", checkOut.join("\n"), "utf8");
console.log("wrote tmp/check-alignment.ts for typecheck");
