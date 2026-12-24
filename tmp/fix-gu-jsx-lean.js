var fs = require("fs");
var enPath = "apps/desktop/src/i18n/messages/en.ts";
var guPath = "apps/desktop/src/i18n/messages/gu.ts";
var enText = fs.readFileSync(enPath, "utf8");

var out = [];
var re = /^\s*"([^"]+)"\s*:\s*"((?:[^"\\]|\\.)*)",?\s*$/gm;
var m;

function emitEntry(key, value) {
  var flat = value.replace(/\n/g, "");
  out.push('  "' + key + '": ' + JSON.stringify(flat) + ',');
}

while ((m = re.exec(enText)) !== null) {
  emitEntry(m[1], m[2]);
}

out.unshift("export const gu: TranslationKey = {");
out.unshift("");
out.unshift('import type { TranslationKey } from "./en";');
out.push("}");
out.push("");
out.push("export {};");

fs.writeFileSync(guPath, out.join("\n"), "utf8");

console.log("gu.ts rewritten with " + (out.length - 4) + " entries");
