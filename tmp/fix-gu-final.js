var fs = require("fs");
var enText = fs.readFileSync("apps/desktop/src/i18n/messages/en.ts", "utf8");

var entries = [];
var re = /^\s*"([^"]+)"\s*:\s*"((?:[^"\\]|\\.)*)",?\s*$/gm;
var m;
while ((m = re.exec(enText)) !== null) {
  entries.push([m[1], m[2]]);
}

var out = [];
out.push('import type { TranslationKey } from "./en";');
out.push("");
out.push("export const gu: TranslationKey = {");

for (var i = 0; i < entries.length; i++) {
  var key = entries[i][0];
  var value = entries[i][1].replace(/\n/g, "");
  out.push('  "' + key + '": ' + JSON.stringify(value) + ',');
}

out.push("}");
out.push("");
out.push("export {};");

fs.writeFileSync("apps/desktop/src/i18n/messages/gu.ts", out.join("\n"), "utf8");

console.log("gu.ts rewrite entries: " + entries.length);
console.log("first 4 lines:");
for (var k = 0; k < Math.min(out.length, 4); k++) {
  console.log((k + 1) + ": " + out[k]);
}
console.log("last 4 lines:");
for (var kk = Math.max(0, out.length - 4); kk < out.length; kk++) {
  console.log((kk + 1) + ": " + out[kk]);
}
