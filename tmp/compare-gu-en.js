var fs = require("fs");
var guText = fs.readFileSync("apps/desktop/src/i18n/messages/gu.ts", "utf8");
var enText = fs.readFileSync("apps/desktop/src/i18n/messages/en.ts", "utf8");

function parseMessages(text) {
  var map = {};
  var re = /^\s*"([^"]+)"\s*:\s*"((?:[^"\\]|\\.)*)",?\s*$/gm;
  var m;
  while ((m = re.exec(text)) !== null) {
    map[m[1]] = m[2];
  }
  return map;
}

var enMap = parseMessages(enText);
var guMap = parseMessages(guText);

var enKeys = Object.keys(enMap);
var guKeys = Object.keys(guMap);

console.log("en keys:", enKeys.length, "gu keys:", guKeys.length);

var orderOk = true;
for (var i = 0; i < enKeys.length; i++) {
  if (enKeys[i] !== guKeys[i]) {
    console.log("order mismatch at", i, "en:", enKeys[i], "gu:", guKeys[i]);
    orderOk = false;
    break;
  }
}
if (orderOk) console.log("order matches");

console.log("gu[scenario.cyclone.cue]:", JSON.stringify(guMap["scenario.cyclone.cue"]));
console.log("en[scenario.cyclone.cue]:", JSON.stringify(enMap["scenario.cyclone.cue"]));
