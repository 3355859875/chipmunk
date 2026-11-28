/*
 * A constrained refinement plan over already extracted, ordered mini-chunks.
 * This module does not call a model or determine sentence boundaries. It
 * preserves source text and builds a separate retrieval representation.
 */
export interface MiniChunk { id: string; text: string }

/** Offsets count Unicode code points, not UTF-16 code units. End is exclusive. */
export interface Span { start: number; end: number }
export interface Edit {
  unitId: string;
  span: Span;
  expected: string;
  evidence: { unitId: string; span: Span };
}
export interface GroupPlan { unitIds: string[]; edits: Edit[] }
export interface RefinedChunk {
  unitIds: string[];
  sourceText: string;
  searchText: string;
  edits: Edit[];
  oversized: boolean;
}
export interface RefinementResult { chunks: RefinedChunk[]; usedFallback: boolean; reason?: string }

function sliceSpan(text: string, span: Span): string | null {
  const chars = Array.from(text);
  if (!Number.isInteger(span?.start) || !Number.isInteger(span?.end) || span.start < 0 || span.end <= span.start || span.end > chars.length) return null;
  return chars.slice(span.start, span.end).join("");
}

function fallback(units: MiniChunk[], maxChars: number, reason: string): RefinementResult {
  return { usedFallback: true, reason, chunks: units.map((u) => ({
    unitIds: [u.id], sourceText: u.text, searchText: u.text, edits: [], oversized: Array.from(u.text).length > maxChars,
  })) };
}

/**
 * Validate an untrusted model plan, or keep every original mini-chunk unchanged.
 * The evidence must be an exact source span, but that alone cannot prove the
 * replacement is semantically correct. A separate evaluation remains needed.
 */
export function applyRefinement(units: MiniChunk[], plan: unknown, maxChars: number): RefinementResult {
  if (!Number.isInteger(maxChars) || maxChars < 1) throw new Error("maxChars must be a positive integer");
  if (units.some((u) => !u.id || typeof u.text !== "string") || new Set(units.map((u) => u.id)).size !== units.length) {
    throw new Error("Mini-chunk IDs must be nonempty and unique");
  }
  const fail = (reason: string) => fallback(units, maxChars, reason);
  if (!Array.isArray(plan) || (!plan.length && units.length)) return fail("invalid_plan");
  const byId = new Map(units.map((u) => [u.id, u]));
  let cursor = 0;
  const chunks: RefinedChunk[] = [];
  for (const candidate of plan) {
    const group = candidate as GroupPlan | null;
    if (!group || !Array.isArray(group.unitIds) || !group.unitIds.length || !Array.isArray(group.edits)) return fail("invalid_group");
    const selected: MiniChunk[] = [];
    for (const id of group.unitIds) {
      if (typeof id !== "string" || units[cursor]?.id !== id) return fail("invalid_coverage_or_order");
      selected.push(units[cursor++]!);
    }
    const editsByUnit = new Map<string, { edit: Edit; replacement: string }[]>();
    for (const edit of group.edits) {
      if (!edit || typeof edit.unitId !== "string" || !group.unitIds.includes(edit.unitId)
        || !edit.evidence || typeof edit.evidence.unitId !== "string") return fail("invalid_edit");
      const unit = byId.get(edit.unitId);
      const evidence = byId.get(edit.evidence.unitId);
      const original = unit && sliceSpan(unit.text, edit.span);
      const replacement = evidence && sliceSpan(evidence.text, edit.evidence.span);
      if (!original || original !== edit.expected || !replacement) return fail("invalid_evidence_or_span");
      const changes = editsByUnit.get(edit.unitId) ?? [];
      changes.push({ edit, replacement });
      editsByUnit.set(edit.unitId, changes);
    }
    const output: string[] = [];
    for (const unit of selected) {
      const edits = (editsByUnit.get(unit.id) ?? []).sort((a, b) => b.edit.span.start - a.edit.span.start);
      const chars = Array.from(unit.text);
      let lastStart = chars.length;
      for (const { edit, replacement } of edits) {
        if (edit.span.end > lastStart) return fail("overlapping_edits");
        chars.splice(edit.span.start, edit.span.end - edit.span.start, ...Array.from(replacement));
        lastStart = edit.span.start;
      }
      output.push(chars.join(""));
    }
    const searchText = output.join("");
    if (Array.from(searchText).length > maxChars) return fail("group_too_large");
    chunks.push({ unitIds: [...group.unitIds], sourceText: selected.map((u) => u.text).join(""), searchText,
      edits: group.edits.map((e) => ({ ...e, span: { ...e.span }, evidence: { ...e.evidence, span: { ...e.evidence.span } } })), oversized: false });
  }
  if (cursor !== units.length) return fail("invalid_coverage_or_order");
  return { chunks, usedFallback: false };
}
