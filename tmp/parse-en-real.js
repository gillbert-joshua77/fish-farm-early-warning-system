var fs = require("fs");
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
console.log("en keys via regex:", Object.keys(enMap).length);
console.log("en app.brandKicker:", JSON.stringify(enMap["app.brandKicker"]));
console.log("en app.sidebarFooter:", JSON.stringify(enMap["app.sidebarFooter"]));
console.log("en app.shellDescription:", JSON.stringify(enMap["app.shellDescription"]));
console.log("en scenario.elNino.cue:", JSON.stringify(enMap["scenario.elNino.cue"]));
console.log("en scenario.cyclone.cue:", JSON.stringify(enMap["scenario.cyclone.cue"]));
