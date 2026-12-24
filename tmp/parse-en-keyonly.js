var fs = require("fs");
var enText = fs.readFileSync("apps/desktop/src/i18n/messages/en.ts", "utf8");
var lines = enText.split("\n");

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

console.log("en keys via regex:", Object.keys(enMap).length);
console.log("first 5 en keys:", Object.keys(enMap).slice(0, 5).join(", "));
console.log("en app.brandKicker:", JSON.stringify(enMap["app.brandKicker"]));
console.log("en app.sidebarFooter:", JSON.stringify(enMap["app.sidebarFooter"]));
console.log("en app.shellDescription:", JSON.stringify(enMap["app.shellDescription"]));
console.log("en scenario.elNino.cue:", JSON.stringify(enMap["scenario.elNino.cue"]));
console.log("en scenario.cyclone.cue:", JSON.stringify(enMap["scenario.cyclone.cue"]));

console.log("--- key-only lines and their values from regex ---");
for (var i = 0; i < lines.length; i++) {
  var line = lines[i];
  var keyOnlyMatch = line.match(/^\s*"([^"]+)"\s*:\s*$/);
  if (keyOnlyMatch) {
    var key = keyOnlyMatch[1];
    console.log(key, "->", JSON.stringify(enMap[key]));
  }
}
