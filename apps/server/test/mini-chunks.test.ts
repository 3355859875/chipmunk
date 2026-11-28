import { describe, expect, test } from "bun:test";
import { makeMiniChunks } from "../src/ingest/mini-chunks";
import { applyRefinement } from "../src/ingest/refinement";

const md = `\n# 巡检\n\n先断电。😀再验电。最后登记。\n\n### 表格\n| 步骤 | 条件 |\n| --- | --- |\n| 检查 | 冷却后 |\n\n\`\`\`sh\n# 不是标题\necho ok\n\`\`\`\n\n## 收尾\n结束。\n`;

describe("deterministic Markdown mini-chunks", () => {
  test("preserves every character and source offset, including emoji and whitespace", () => {
    const chunks = makeMiniChunks(md, "doc_a", 12);
    expect(chunks.map((c) => c.text).join("")).toBe(md);
    for (const c of chunks) expect(md.slice(c.start, c.end)).toBe(c.text);
    expect(chunks.map((c) => c.id)).toEqual(makeMiniChunks(md, "doc_a", 12).map((c) => c.id));
    expect(makeMiniChunks(md + "!", "doc_a", 12)[0]!.id).not.toBe(chunks[0]!.id);
    const fallback = applyRefinement(chunks, null, 12);
    expect(fallback.usedFallback).toBe(true);
    expect(fallback.chunks.map((c) => c.sourceText).join("")).toBe(md);
  });

  test("keeps tables and code indivisible and tracks the heading path", () => {
    const chunks = makeMiniChunks(md, "doc_a", 12);
    const table = chunks.find((c) => c.kind === "table")!;
    const code = chunks.find((c) => c.kind === "code")!;
    expect(table.headingPath).toEqual(["巡检", "表格"]);
    expect(table.atomic).toBe(true);
    expect(table.oversized).toBe(true);
    expect(table.text).toContain("| 检查 | 冷却后 |");
    expect(code.atomic).toBe(true);
    expect(code.text).toContain("# 不是标题");
    expect(chunks.find((c) => c.text.includes("结束。"))!.headingPath).toEqual(["巡检", "收尾"]);
  });

  test("uses sentence boundaries and flags an indivisible oversized sentence", () => {
    const chunks = makeMiniChunks("第一句。第二句！第三句？", "doc_b", 5);
    expect(chunks.map((c) => c.text)).toEqual(["第一句。", "第二句！", "第三句？"]);
    const long = makeMiniChunks("这是一句很长很长的句子。", "doc_b", 5);
    expect(long).toHaveLength(1);
    expect(long[0]!.oversized).toBe(true);
    expect(makeMiniChunks("", "doc_b", 5)).toEqual([]);
    expect(() => makeMiniChunks("text", "", 5)).toThrow("Invalid");
  });
});
