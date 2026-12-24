var fs = require("fs");
var enText = fs.readFileSync("apps/desktop/src/i18n/messages/en.ts", "utf8");

var out = [];
var re = /^\s*"([^"]+)"\s*:\s*"((?:[^"\\]|\\.)*)",?\s*$/gm;
var m;

function emitEntry(key, value) {
  // collapse embedded newlines (should not happen with this regex)
  var flat = value.replace(/\n/g, "");
  out.push('  "' + key + '": ' + JSON.stringify(flat) + ',');
}

// walk en.ts in order, extracting key:value entries
while ((m = re.exec(enText)) !== null) {
  emitEntry(m[1], m[2]);
}

out.unshift("export const gu: TranslationKey = {");
out.unshift("");
out.unshift('import type { TranslationKey } from "./en";');
out.push("}");
out.push("");
out.push("export {};");

fs.writeFileSync("apps/desktop/src/i18n/messages/gu.ts", out.join("\n"), "utf8");

console.log("gu.ts rewritten with " + (out.length - 4) + " entries (header/footer excluded)");
console.log("first 3 entries:");
for (var i = 3; i < 6; i++) console.log(out[i]);
console.log("last 2 entries:");
for (var j = out.length - 2; j < out.length; j++) console.log(out[j]);
