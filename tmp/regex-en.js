var fs = require("fs");
var enText = fs.readFileSync("apps/desktop/src/i18n/messages/en.ts", "utf8");
var re = /^\s*"([^"]+)"\s*:\s*"((?:[^"\\]|\\.)*)",?\s*$/gm;
var m;
var count = 0;
var entries = [];
while ((m = re.exec(enText)) !== null) {
  count++;
  entries.push(m[1]);
}
console.log("regex matches:", count);
console.log("first 5 keys:", entries.slice(0, 5).join(", "));
console.log("last 5 keys:", entries.slice(-5).join(", "));
