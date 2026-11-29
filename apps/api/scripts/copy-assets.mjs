import fs from "node:fs";
import path from "node:path";

function copyNonTs(srcDir, distDir) {
  if (!fs.existsSync(srcDir)) return;
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const distPath = path.join(distDir, entry.name);
    if (entry.isDirectory()) {
      copyNonTs(srcPath, distPath);
    } else if (!entry.name.endsWith(".ts")) {
      fs.mkdirSync(path.dirname(distPath), { recursive: true });
      fs.copyFileSync(srcPath, distPath);
      console.log("Copied asset:", path.relative(process.cwd(), distPath));
    }
  }
}

copyNonTs(path.resolve("src"), path.resolve("dist"));