import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { Glob } from "bun";
import { join } from "node:path";

// Every t("…") in the web app needs a Chinese entry in ZH (src/i18n.ts).
test("every UI string has a Chinese translation", () => {
  const src = join(import.meta.dir, "../src");
  const i18n = readFileSync(join(src, "i18n.ts"), "utf8");
  const keys = new Set([...i18n.matchAll(/^\s+"((?:[^"\\]|\\.)*)":/gm)].map((m) => m[1]));
  const missing: string[] = [];
  for (const f of new Glob("**/*.{ts,tsx}").scanSync(src)) {
    if (f === "i18n.ts") continue;
    for (const m of readFileSync(join(src, f), "utf8").matchAll(/\bt\("((?:[^"\\]|\\.)*)"/g)) if (!keys.has(m[1])) missing.push(`${f}: ${m[1]}`);
  }
  expect(missing).toEqual([]);
});

// Every documented API error code (docs/errors.md) has a message in both languages.
test("every API error code has a message", () => {
  const md = readFileSync(join(import.meta.dir, "../../../docs/errors.md"), "utf8");
  const codes = [...md.matchAll(/^\| `([a-z_]+)` \|/gm)].map((m) => m[1]!);
  // Read as text: importing errors.ts would touch localStorage.
  const src = readFileSync(join(import.meta.dir, "../src/errors.ts"), "utf8");
  const known = new Set([...src.matchAll(/^  ([a-z_]+): \{ en: "/gm)].map((m) => m[1]));
  expect(codes.length).toBeGreaterThan(10);
  expect(codes.filter((c) => !known.has(c))).toEqual([]);
});
