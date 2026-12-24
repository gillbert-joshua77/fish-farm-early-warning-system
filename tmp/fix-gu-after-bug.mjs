import { readFileSync, writeFileSync } from "node:fs";

const path = "apps/desktop/src/i18n/messages/gu.ts";
let text = readFileSync(path, "utf8");

// The deduplication left a malformed header:
//  export const gu: TranslationKey = {
//  export {};
//    "app.brandTitle": ...
// plus a later duplicate export block.
// Rewrite to:
//  import type { TranslationKey } from "./en";
//  export const gu: TranslationKey = {
//    ...keys...
//  }
//  export {};

const importHeader = `import type { TranslationKey } from "./en";\n\nexport const gu: TranslationKey = {\n`;

const lines = text.split("\n");
const keyLines = [];
let seenExport = false;
let pastFirstBlock = false;

for (let i = 0; i < lines.length; i++) {
  const line = lines[i];
  if (line.startsWith("export const gu")) {
    if (!seenExport) {
      seenExport = true;
      // skip this line; we write our own header
      continue;
    } else {
      // second export block — skip everything until its closing }
      if (!pastFirstBlock) {
        pastFirstBlock = true;
      }
      continue;
    }
  }
  if (pastFirstBlock) {
    // still inside the duplicate block until we hit a closing brace at root level
    if (/^\s*\}\s*$/.test(line)) {
      pastFirstBlock = false;
    }
    continue;
  }
  if (line.trim() === "export {};" && !seenExport) {
    // skip the malformed export {} that ended up inside the header
    continue;
  }
  if (line.startsWith("import type")) {
    // we will emit our own import
    continue;
  }
  // key/blank/comment lines
  if (seenExport && !pastFirstBlock) {
    keyLines.push(line);
  } else {
    // before first export (should be none now)
    continue;
  }
}

// strip a trailing duplicated trailing export {} if present twice
const finalKeyLines = [];
let exportBraceSeen = 0;
for (const l of keyLines) {
  if (l.trim() === "export {};") {
    exportBraceSeen++;
    if (exportBraceSeen === 1) finalKeyLines.push(l);
    continue;
  }
  finalKeyLines.push(l);
}

const out = [
  importHeader,
  ...finalKeyLines,
].join("\n");

writeFileSync(path, out, "utf8");
console.log("gu.ts header rebuilt with single clean export");
