var fs = require("fs");
var guText = fs.readFileSync("apps/desktop/src/i18n/messages/gu.ts", "utf8");
var enText = fs.readFileSync("apps/desktop/src/i18n/messages/en.ts", "utf8");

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
var guMap = parseMessages(guText);

var enKeys = Object.keys(enMap);
var guKeys = Object.keys(guMap);

console.log("en keys:", enKeys.length, "gu keys:", guKeys.length);

var onlyInEn = [];
var onlyInGu = [];
var allKeys = enKeys.concat(guKeys).filter(function(k, i, a) { return a.indexOf(k) === i; });
for (var k of allKeys) {
  if (!guMap[k]) onlyInEn.push(k);
  if (!enMap[k]) onlyInGu.push(k);
}
console.log("only in en:", onlyInEn.length ? onlyInEn.join(", ") : "none");
console.log("only in gu:", onlyInGu.length ? onlyInGu.join(", ") : "none");

var scenarioOnlyInEn = enKeys.filter(function(k) { return k.indexOf("scenario.") === 0 && !guMap[k]; });
console.log("scenario keys only in en:", scenarioOnlyInEn.length ? scenarioOnlyInEn.join(", ") : "none");

var valueDrift = [];
for (var key of enKeys) {
  if (enMap[key] !== guMap[key]) valueDrift.push(key);
}
console.log("value drift count:", valueDrift.length);
if (valueDrift.length) console.log("first 8 value-drift keys:", valueDrift.slice(0, 8).join(", "));

console.log("gu[scenario.cyclone.cue]:", JSON.stringify(guMap["scenario.cyclone.cue"]));
console.log("en[scenario.cyclone.cue]:", JSON.stringify(enMap["scenario.cyclone.cue"]));
