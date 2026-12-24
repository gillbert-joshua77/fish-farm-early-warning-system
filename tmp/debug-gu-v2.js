var fs = require('fs');
var enText = fs.readFileSync('apps/desktop/src/i18n/messages/en.ts', 'utf8');
var lines = enText.split('\n');
var out = [];
var pendingKey = null;
var pendingValueLines = [];

function flushPending() {
  if (pendingKey !== null) {
    var value = pendingValueLines.join('');
    var flat = value.replace(/\n/g, '');
    out.push('  "' + pendingKey + '": ' + JSON.stringify(flat) + ',');
    pendingKey = null;
    pendingValueLines = [];
  }
}

for (var i = 0; i < lines.length; i++) {
  var line = lines[i];
  console.log('I' + (i+1) + ': ' + JSON.stringify(line));

  if (line.trim() === 'export const en = {') {
    out.push('import type { TranslationKey } from "./en";');
    out.push('');
    out.push('export const gu: TranslationKey = {');
    continue;
  }

  if (line.indexOf('}') !== -1) {
    var braceCount = (line.match(/}/g) || []).length;
    if (braceCount >= 1) {
      flushPending();
      out.push('}');
      out.push('');
      out.push('export {};');
      break;
    }
    continue;
  }

  var keyStartMatch = line.match(/^\s*"([^"]+)"\s*:\s*$/);
  if (keyStartMatch) {
    pendingKey = keyStartMatch[1];
    console.log('  key-only: ' + pendingKey);
    var j = i + 1;
    while (j < lines.length) {
      var cont = lines[j];
      console.log('    lookahead L' + (j+1) + ': ' + JSON.stringify(cont));
      var valMatch = cont.match(/^\s*"((?:[^"\]|\.)*)",?\s*$/);
      if (valMatch) {
        pendingValueLines.push(valMatch[1]);
        console.log('    value: ' + valMatch[1].slice(0,30));
        j++;
        break;
      }
      if (cont.trim() === '' || cont.trim().indexOf('//') === 0) {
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
    var valMatch2 = line.match(/^\s*"((?:[^"\]|\.)*)",?\s*$/);
    if (valMatch2) {
      pendingValueLines.push(valMatch2[1]);
      console.log('  value (pending): ' + valMatch2[1].slice(0,30));
      continue;
    }
    flushPending();
    i = i - 1;
    continue;
  }

  if (line.indexOf('as const') !== -1 || line.indexOf('satisfies') !== -1 || line.indexOf('Record<string, string>') !== -1) {
    console.log('  skip type assertion');
    continue;
  }

  if (line.trim() === '') {
    out.push(line);
    console.log('  blank');
    continue;
  }

  if (line.trim().indexOf('//') === 0) {
    out.push(line);
    console.log('  comment');
    continue;
  }
}

console.log('out length:', out.length);
console.log('out head:');
for (var k = 0; k < Math.min(out.length, 12); k++) console.log(out[k]);
console.log('out tail:');
for (var kk = Math.max(0, out.length - 6); kk < out.length; kk++) console.log(out[kk]);
