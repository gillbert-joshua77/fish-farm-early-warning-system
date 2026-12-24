var fs = require("fs");
var enText = fs.readFileSync("apps/desktop/src/i18n/messages/en.ts", "utf8");
var guText = fs.readFileSync("apps/desktop/src/i18n/messages/gu.ts", "utf8");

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

console.log("en keys:", Object.keys(enMap).length);
console.log("gu keys:", Object.keys(guMap).length);
console.log("keys only in en:", Object.keys(enMap).filter(function(k){ return !(k in guMap); }).join(", "));
console.log("keys only in gu:", Object.keys(guMap).filter(function(k){ return !(k in enMap); }).join(", "));

console.log("scenario.elNino.cue in gu:", JSON.stringify(guMap["scenario.elNino.cue"]));
console.log("scenario.cyclone.cue in gu:", JSON.stringify(guMap["scenario.cyclone.cue"]));
