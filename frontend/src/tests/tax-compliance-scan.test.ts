import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";

const FORBIDDEN_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: "CGST", regex: /\bCGST\b/i },
  { label: "SGST", regex: /\bSGST\b/i },
  { label: "IGST", regex: /\bIGST\b/i },
  { label: "GST (non-GSTIN)", regex: /\bGST\b(?!IN)/i },
  { label: "5% tax", regex: /(?<!\d)5%/i },
  { label: "Tax Mode/Inclusive/Exclusive", regex: /\bTax\s+(Mode|Inclusive|Exclusive|Receipt)\b/i },
  { label: "TAX INVOICE without NOT A", regex: /(?<!NOT A )TAX INVOICE/i },
];

function walkFiles(dir: string, exts: string[]): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (["node_modules", "tests", "__tests__"].includes(entry.name)) continue;
      results.push(...walkFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

describe("S1 Tax & GST Compliance Scan", () => {
  it("contains zero forbidden tax/GST/5% strings in frontend source and EN/TA i18n", () => {
    const srcRoot = path.resolve(__dirname, "..");
    const files = walkFiles(srcRoot, [".ts", ".tsx", ".json"]).filter(
      (f) => !f.endsWith(path.join("types", "api.ts"))
    );

    const hits: string[] = [];
    for (const file of files) {
      const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (/^\s*(\/\/|\*)/.test(line)) return;
        for (const { label, regex } of FORBIDDEN_PATTERNS) {
          if (regex.test(line)) {
            hits.push(`${path.relative(srcRoot, file)}:${idx + 1} [${label}] ${line.trim()}`);
          }
        }
      });
    }
    expect(hits).toEqual([]);
  });

  it("contains zero forbidden tax/GST/5% strings in built web and native bundles (if built)", () => {
    const frontendRoot = path.resolve(__dirname, "../..");
    const bundleDirs = [
      path.join(frontendRoot, "dist", "assets"),
      path.resolve(frontendRoot, "../mobile/android/app/src/main/assets/public/assets"),
    ];
    const hits: string[] = [];
    for (const dir of bundleDirs) {
      for (const file of walkFiles(dir, [".js"])) {
        const content = fs.readFileSync(file, "utf8");
        for (const { label, regex } of FORBIDDEN_PATTERNS) {
          const match = content.match(regex);
          if (match) {
            hits.push(`${path.basename(file)} [${label}] matched "${match[0]}"`);
          }
        }
      }
    }
    expect(hits).toEqual([]);
  });
});
