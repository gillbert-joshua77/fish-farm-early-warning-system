var fs = require("fs");
var enText = fs.readFileSync("apps/desktop/src/i18n/messages/en.ts", "utf8");

function parseMessages(text) {
  var map = {};
  var re = new RegExp("^\\s*\"([^\"]+)\"\\s*:\\s*\"((?:[^\"\\\\]|\\\\.)*)\",?\\s*$", "gm");
  var m;
  var order = [];
  while ((m = re.exec(text)) !== null) {
    map[m[1]] = m[2];
    order.push(m[1]);
  }
  return { map: map, order: order };
}

var en = parseMessages(enText);

console.log("en keys:", en.order.length);

var out = [];
out.push('import type { TranslationKey } from "./en";');
out.push("");
out.push("export const gu: TranslationKey = {");

for (var i = 0; i < en.order.length; i++) {
  var key = en.order[i];
  var value = en.map[key].replace(/\n/g, "");
  out.push('  "' + key + '": ' + JSON.stringify(value) + ',');
}

out.push("}");
out.push("");
out.push("export {};");

fs.writeFileSync("apps/desktop/src/i18n/messages/gu.ts", out.join("\n"), "utf8");

console.log("gu.ts rewrite entries: " + en.order.length);
console.log("first 4 lines:");
for (var k = 0; k < Math.min(out.length, 4); k++) {
  console.log((k + 1) + ": " + out[k]);
}
console.log("last 4 lines:");
for (var kk = Math.max(0, out.length - 4); kk < out.length; kk++) {
  console.log((kk + 1) + ": " + out[kk]);
}
