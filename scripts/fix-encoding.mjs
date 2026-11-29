import fs from "node:fs";
import path from "node:path";

const CP1252_EXTRA = new Map([
  [0x20ac, 0x80], [0x201a, 0x82], [0x0192, 0x83], [0x201e, 0x84],
  [0x2026, 0x85], [0x2020, 0x86], [0x2021, 0x87], [0x02c6, 0x88],
  [0x2030, 0x89], [0x0160, 0x8a], [0x2039, 0x8b], [0x0152, 0x8c],
  [0x017d, 0x8e], [0x2018, 0x91], [0x2019, 0x92], [0x201c, 0x93],
  [0x201d, 0x94], [0x2022, 0x95], [0x2013, 0x96], [0x2014, 0x97],
  [0x02dc, 0x98], [0x2122, 0x99], [0x0161, 0x9a], [0x203a, 0x9b],
  [0x0153, 0x9c], [0x017e, 0x9e], [0x0178, 0x9f],
]);

const decoder = new TextDecoder("utf-8", { fatal: true });

function toCp1252Byte(code) {
  if (code <= 0xff) return code;
  return CP1252_EXTRA.get(code) ?? -1;
}

function expectedUtf8Len(b) {
  if (b >= 0xc2 && b <= 0xdf) return 2;
  if (b >= 0xe0 && b <= 0xef) return 3;
  if (b >= 0xf0 && b <= 0xf4) return 4;
  return 0;
}

function fixOnce(text) {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const b0 = toCp1252Byte(text.charCodeAt(i));
    const len = expectedUtf8Len(b0);
    if (len > 0 && i + len <= text.length) {
      const bytes = new Uint8Array(len);
      bytes[0] = b0;
      let ok = true;
      for (let k = 1; k < len; k++) {
        const bk = toCp1252Byte(text.charCodeAt(i + k));
        if (bk < 0x80 || bk > 0xbf) {
          ok = false;
          break;
        }
        bytes[k] = bk;
      }
      if (ok) {
        try {
          out += decoder.decode(bytes);
          i += len;
          continue;
        } catch {
          // Fall through if not valid UTF-8
        }
      }
    }
    out += text[i];
    i += 1;
  }
  return out;
}

function repairText(text) {
  let current = text;
  for (let pass = 0; pass < 3; pass++) {
    const next = fixOnce(current);
    if (next === current) break;
    current = next;
  }
  return current;
}

const roots = ["apps/storefront/src", "apps/admin/src"];
const exts = new Set([".ts", ".tsx", ".css"]);
const fixedFiles = [];
const replacementWarnings = [];

function walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
    } else if (exts.has(path.extname(entry.name))) {
      const original = fs.readFileSync(full, "utf8");
      const repaired = repairText(original);
      if (repaired !== original) {
        fs.writeFileSync(full, repaired, "utf8");
        fixedFiles.push(full);
      }
      if (repaired.includes("\ufffd")) {
        replacementWarnings.push(full);
      }
    }
  }
}

for (const root of roots) walk(root);

console.log(`Repaired ${fixedFiles.length} file(s):`);
for (const f of fixedFiles) console.log("  -", f);
if (replacementWarnings.length > 0) {
  console.log("Files with U+FFFD replacement chars to check:", replacementWarnings);
}