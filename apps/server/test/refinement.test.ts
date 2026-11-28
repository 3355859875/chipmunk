import { describe, expect, test } from "bun:test";
import { applyRefinement, type MiniChunk } from "../src/ingest/refinement";

const units: MiniChunk[] = [
  { id: "a", text: "😀逆变器A需要断电。\n" },
  { id: "b", text: "该设备冷却后才能检修。\n" },
  { id: "c", text: "完成后登记。" },
];
const edit = { unitId: "b", span: { start: 0, end: 3 }, expected: "该设备", evidence: { unitId: "a", span: { start: 1, end: 5 } } };

describe("refinement plan validation", () => {
  test("keeps source verbatim and uses a traceable source span only for the retrieval copy", () => {
    const r = applyRefinement(units, [{ unitIds: ["a", "b"], edits: [edit] }, { unitIds: ["c"], edits: [] }], 100);
    expect(r.usedFallback).toBe(false);
    expect(r.chunks[0]!.sourceText).toBe(units[0]!.text + units[1]!.text);
    expect(r.chunks[0]!.searchText).toContain("逆变器A冷却后才能检修");
    expect(r.chunks[0]!.edits[0]).toEqual(edit);
    expect(r.chunks.flatMap((c) => c.unitIds)).toEqual(["a", "b", "c"]);
  });

  test("falls back without losing text when coverage is partial, duplicated or reordered", () => {
    for (const plan of [
      [{ unitIds: ["a", "b"], edits: [] }],
      [{ unitIds: ["a", "a", "b", "c"], edits: [] }],
      [{ unitIds: ["a", "c", "b"], edits: [] }],
      [{ unitIds: ["a", "unknown", "c"], edits: [] }],
    ]) {
      const r = applyRefinement(units, plan, 100);
      expect(r.usedFallback).toBe(true);
      expect(r.chunks.map((c) => c.sourceText).join("")).toBe(units.map((u) => u.text).join(""));
      expect(r.chunks.every((c) => c.searchText === c.sourceText)).toBe(true);
    }
  });

  test("rejects fabricated evidence, mismatched offsets, overlapping edits, and oversized groups", () => {
    const group = (edits: unknown[]) => [{ unitIds: ["a", "b", "c"], edits }];
    for (const plan of [
      group([{ ...edit, evidence: { unitId: "missing", span: { start: 0, end: 2 } } }]),
      group([{ ...edit, expected: "别的文字" }]),
      group([{ ...edit, evidence: { unitId: "a", span: { start: 0, end: 999 } } }]),
      group([edit, edit]),
      group([{ ...edit, unitId: "missing" }]),
    ]) expect(applyRefinement(units, plan, 100).usedFallback).toBe(true);
    const fallback = applyRefinement(units, group([]), 5);
    expect(fallback.usedFallback).toBe(true);
    expect(fallback.reason).toBe("group_too_large");
    expect(fallback.chunks.some((c) => c.oversized)).toBe(true);
  });

  test("rejects ambiguous source identifiers and invalid bounds", () => {
    expect(() => applyRefinement([units[0]!, units[0]!], [], 10)).toThrow("unique");
    expect(() => applyRefinement(units, [], 0)).toThrow("positive integer");
    expect(applyRefinement([], [], 10)).toEqual({ chunks: [], usedFallback: false });
  });
});
