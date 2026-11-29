import fs from "node:fs";
import path from "node:path";

const layoutPath = path.resolve("apps/storefront/src/app/layout.tsx");
let layout = fs.readFileSync(layoutPath, "utf8");
const lines = layout.split(/\r?\n/);

const toInsert = [];
if (!layout.includes("@/styles/demo-notice.css")) {
  toInsert.push('import "@/styles/demo-notice.css";');
}
if (!layout.includes("import { DemoRouteNotice }")) {
  toInsert.push('import { DemoRouteNotice } from "@/components/DemoRouteNotice";');
}

if (toInsert.length > 0) {
  let insertAt = lines.findIndex((l) => /^(export\s+|function\s+|const\s+)/.test(l.trim()));
  if (insertAt === -1) insertAt = 0;
  lines.splice(insertAt, 0, ...toInsert, "");
}

layout = lines.join("\n");
if (!layout.includes("<DemoRouteNotice")) {
  layout = layout.replace(/(\{children\})/, "<DemoRouteNotice />\n        $1");
}

fs.writeFileSync(layoutPath, layout, "utf8");
console.log("Updated imports in:", layoutPath);
console.log(lines.slice(0, 22).join("\n"));