import fs from "node:fs";
import path from "node:path";

const repoRoot = path.resolve(import.meta.dirname, "..");
const srcRoot = path.join(repoRoot, "frontend", "src");
const targetDirs = [path.join(srcRoot, "pages"), path.join(srcRoot, "components")];

function walk(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "__tests__") continue;
      out.push(...walk(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

const allSrcFiles = walk(srcRoot);
const fileContents = new Map(allSrcFiles.map((f) => [f, fs.readFileSync(f, "utf8")]));

const unused = [];
const exportRe = /^\s*export\s+(?:const|function|class)\s+([A-Za-z0-9_]+)/gm;

for (const dir of targetDirs) {
  for (const file of walk(dir)) {
    const rel = path.relative(srcRoot, file).replace(/\\/g, "/");
    // Skip shadcn/ui primitive barrels where Radix primitives are re-exported
    if (rel.startsWith("components/ui/")) continue;
    const content = fileContents.get(file) || "";
    let match;
    while ((match = exportRe.exec(content)) !== null) {
      const sym = match[1];
      const symRe = new RegExp(`\\b${sym}\\b`);
      let usedElsewhere = false;
      for (const [otherFile, otherContent] of fileContents.entries()) {
        if (otherFile === file) continue;
        if (symRe.test(otherContent)) {
          usedElsewhere = true;
          break;
        }
      }
      if (!usedElsewhere) {
        unused.push(`${rel}: unused export '${sym}'`);
      }
    }
  }
}

if (unused.length > 0) {
  console.error("FAIL: Unused exports found in src/pages or src/components:");
  for (const line of unused) console.error("  " + line);
  process.exit(1);
}

console.log("PASS: 0 unused exports in src/pages and src/components.");
