var fs = require("fs");
var enText = fs.readFileSync("apps/desktop/src/i18n/messages/en.ts", "utf8");
var guText = fs.readFileSync("apps/desktop/src/i18n/messages/gu.ts", "utf8");

function parseMessages(text) {
  var map = {};
  var re = new RegExp("^\s*\"([^\"]+)\"\s*:\s*\"((?:[^\"\\]|\\.)*)\",?\s*$", "gm");
  var m;
  var order = [];
  while ((m = re.exec(text)) !== null) {
    map[m[1]] = m[2];
    order.push(m[1]);
  }
  return { map: map, order: order };
}

var en = parseMessages(enText);
var gu = parseMessages(guText);

console.log("en keys:", en.order.length, "gu keys:", gu.order.length);

var ok = true;
for (var i = 0; i < en.order.length; i++) {
  if (en.order[i] !== gu.order[i]) {
    console.log("order mismatch at index", i, "en:", en.order[i], "gu:", gu.order[i]);
    ok = false;
    break;
  }
}
if (ok) console.log("order matches");

var enKeysOnly = [];
var guKeysOnly = [];
var allKeys = {};
for (var k of en.order) allKeys[k] = 1;
for (var k of gu.order) {
  if (!allKeys[k]) guKeysOnly.push(k);
}
for (var k of en.order) {
  if (!gu.map[k]) enKeysOnly.push(k);
}
console.log("keys only in en:", enKeysOnly.length ? enKeysOnly.join(", ") : "none");
console.log("keys only in gu:", guKeysOnly.length ? guKeysOnly.join(", ") : "none");

console.log("gu[scenario.cyclone.cue]:", JSON.stringify(gu.map["scenario.cyclone.cue"]));
console.log("en[scenario.cyclone.cue]:", JSON.stringify(en.map["scenario.cyclone.cue"]));

var mismatches = [];
for (var key of en.order) {
  if (en.map[key] !== gu.map[key]) mismatches.push(key);
}
console.log("value mismatches:", mismatches.length ? mismatches.join(", ") : "none");
