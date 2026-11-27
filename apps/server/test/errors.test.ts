import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? sources(p) : p.endsWith(".ts") ? [p] : [];
  });
}

/** Every error code the server can send, found by the ways the code builds errors. */
function usedCodes(): Set<string> {
  const text = sources(join(root, "src")).map((p) => readFileSync(p, "utf8")).join("\n");
  const patterns = [
    /(?:badRequest|conflict)\("([a-z_]+)"/g,
    /new ApiError\(\d+, "([a-z_]+)"/g,
  ];
  const codes = new Set<string>();
  for (const re of patterns) for (const m of text.matchAll(re)) codes.add(m[1]!);
  // `error: "a" | "b"` in result types (e.g. PollResult), and `error: "a"` in literals
  for (const m of text.matchAll(/error: ("[a-z_]+"(?: \| "[a-z_]+")*)/g)) {
    for (const c of m[1]!.matchAll(/"([a-z_]+)"/g)) codes.add(c[1]!);
  }
  for (const fixed of ["unauthorized", "forbidden", "not_found"]) codes.add(fixed); // lib/errors.ts helpers
  return codes;
}

function documentedCodes(): Set<string> {
  const md = readFileSync(join(root, "../../docs/errors.md"), "utf8");
  return new Set([...md.matchAll(/^\| `([a-z_]+)` \|/gm)].map((m) => m[1]!));
}

describe("docs/errors.md", () => {
  test("lists every error code the server uses, and nothing else", () => {
    const used = usedCodes(), documented = documentedCodes();
    expect([...used].filter((c) => !documented.has(c)).sort()).toEqual([]);
    expect([...documented].filter((c) => !used.has(c)).sort()).toEqual([]);
  });
});
