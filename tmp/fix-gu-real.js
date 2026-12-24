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
console.log("en scenario.elNino.cue via regex:", JSON.stringify(enMap["scenario.elNino.cue"]));
console.log("en scenario.cyclone.cue via regex:", JSON.stringify(enMap["scenario.cyclone.cue"]));

var out = [];
var pendingKey = null;
var pendingValueLines = [];
var keyOnlyLines = [];

function flushPending() {
  if (pendingKey !== null) {
    var value = pendingValueLines.join("");
    var flat = value.replace(/\n/g, "");
    out.push('  "' + pendingKey + '": ' + JSON.stringify(flat) + ',');
    pendingKey = null;
    pendingValueLines = [];
  }
}

for (var i = 0; i < lines.length; i++) {
  var line = lines[i];

  if (line.trim() === "export const en = {") {
    out.push('import type { TranslationKey } from "./en";');
    out.push("");
    out.push("export const gu: TranslationKey = {");
    continue;
  }

  if (line.indexOf("}") !== -1) {
    var braceCount = (line.match(/}/g) || []).length;
    if (braceCount >= 1) {
      flushPending();
      out.push("}");
      out.push("");
      out.push("export {};");
      break;
    }
    continue;
  }

  var keyStartMatch = line.match(/^\s*"([^"]+)"\s*:\s*$/);
  if (keyStartMatch) {
    pendingKey = keyStartMatch[1];
    keyOnlyLines.push(pendingKey);
    var j = i + 1;
    while (j < lines.length) {
      var cont = lines[j];
      var valMatch = cont.match(/^\s*"((?:[^"\\]|\\.)*)",?\s*$/);
      if (valMatch) {
        pendingValueLines.push(valMatch[1]);
        j++;
        break;
      }
      if (cont.trim() === "" || cont.trim().indexOf("//") === 0) {
        j++;
        continue;
      }
      break;
    }
    flushPending();
    i = j - 1;
    continue;
  }

  if (pendingKey !== null) {
    var valMatch2 = line.match(/^\s*"((?:[^"\\]|\\.)*)",?\s*$/);
    if (valMatch2) {
      pendingValueLines.push(valMatch2[1]);
      continue;
    }
    flushPending();
    i = i - 1;
    continue;
  }

  if (line.indexOf("as const") !== -1 || line.indexOf("satisfies") !== -1 || line.indexOf("Record<string, string>") !== -1) {
    continue;
  }

  if (line.trim() === "") {
    out.push(line);
    continue;
  }

  if (line.trim().indexOf("//") === 0) {
    out.push(line);
    continue;
  }
}

console.log("key-only lines count:", keyOnlyLines.length);
console.log("first 5 key-only lines:", keyOnlyLines.slice(0, 5).join(", "));

fs.writeFileSync("apps/desktop/src/i18n/messages/gu.ts", out.join("\n"), "utf8");

var entryCount = 0;
for (var k = 0; k < out.length; k++) {
  if (out[k].indexOf('"') !== -1) entryCount++;
}
console.log("gu.ts rewrite entries:", entryCount);
