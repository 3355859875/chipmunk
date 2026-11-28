import { createHash } from "node:crypto";
import type { MiniChunk } from "./refinement";

export interface StructuredMiniChunk extends MiniChunk {
  /** UTF-16 offsets into the exact input Markdown, end exclusive. */
  start: number;
  end: number;
  kind: "heading" | "paragraph" | "table" | "code";
  headingPath: string[];
  atomic: boolean;
  oversized: boolean;
}

type Line = { start: number; end: number; text: string };
type Block = { start: number; end: number; kind: StructuredMiniChunk["kind"]; headingPath: string[]; atomic: boolean };
const heading = (line: string) => line.match(/^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*(?:\n|$)/);
const fence = (line: string) => line.match(/^ {0,3}(`{3,}|~{3,})/);
const tableSeparator = (line: string) => /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line.trim());
const size = (s: string) => Array.from(s).length;

/**
 * A conservative Markdown skeleton. It preserves the input exactly and flags
 * long indivisible units; layout detection and a tokenizer are future work.
 */
export function makeMiniChunks(markdown: string, documentId: string, maxChars: number): StructuredMiniChunk[] {
  if (!documentId || !Number.isInteger(maxChars) || maxChars < 1) throw new Error("Invalid document ID or limit");
  const lines: Line[] = [];
  for (const m of markdown.matchAll(/[^\n]*(?:\n|$)/g)) {
    if (m[0]) lines.push({ start: m.index, end: m.index + m[0].length, text: m[0] });
  }
  const blocks: Block[] = [];
  const path: { level: number; title: string }[] = [];
  let i = 0;
  const isTable = (at: number) => !!lines[at + 1] && lines[at]!.text.includes("|") && tableSeparator(lines[at + 1]!.text);
  const add = (start: number, end: number, kind: Block["kind"], atomic = false) => blocks.push({ start, end, kind, atomic, headingPath: path.map((h) => h.title) });
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.text.trim()) {
      if (blocks.length) blocks[blocks.length - 1]!.end = line.end;
      else add(line.start, line.end, "paragraph");
      i++;
      continue;
    }
    const f = fence(line.text);
    if (f) {
      const marker = f[1]!;
      let end = line.end;
      i++;
      while (i < lines.length) {
        const current = lines[i++]!;
        end = current.end;
        const closing = current.text.trim();
        if (closing[0] === marker[0] && new RegExp(`^${marker[0]}{${marker.length},}\\s*$`).test(closing)) break;
      }
      add(line.start, end, "code", true);
      continue;
    }
    const h = heading(line.text);
    if (h) {
      const level = h[1]!.length;
      while (path.length && path[path.length - 1]!.level >= level) path.pop();
      path.push({ level, title: h[2]!.trim() });
      add(line.start, line.end, "heading");
      i++;
      continue;
    }
    if (isTable(i)) {
      let end = lines[i + 1]!.end;
      i += 2;
      while (i < lines.length && lines[i]!.text.trim() && lines[i]!.text.includes("|")) end = lines[i++]!.end;
      add(line.start, end, "table", true);
      continue;
    }
    let end = line.end;
    i++;
    while (i < lines.length && lines[i]!.text.trim() && !heading(lines[i]!.text) && !fence(lines[i]!.text) && !isTable(i)) end = lines[i++]!.end;
    add(line.start, end, "paragraph");
  }
  const version = createHash("sha256").update(documentId).update("\0").update(markdown).digest("hex");
  const out: StructuredMiniChunk[] = [];
  const emit = (b: Block, start: number, end: number) => {
    const text = markdown.slice(start, end);
    const id = `mini_${createHash("sha256").update(`${version}:${start}:${end}`).digest("hex").slice(0, 24)}`;
    out.push({ id, text, start, end, kind: b.kind, headingPath: [...b.headingPath], atomic: b.atomic, oversized: size(text) > maxChars });
  };
  const segmenter = new Intl.Segmenter("zh", { granularity: "sentence" });
  for (const b of blocks) {
    const text = markdown.slice(b.start, b.end);
    if (b.atomic || b.kind === "heading" || size(text) <= maxChars) { emit(b, b.start, b.end); continue; }
    let start = 0;
    let end = 0;
    for (const part of segmenter.segment(text)) {
      const next = part.index + part.segment.length;
      if (end > start && size(text.slice(start, next)) > maxChars) { emit(b, b.start + start, b.start + end); start = end; }
      end = next;
    }
    if (end > start) emit(b, b.start + start, b.start + end);
  }
  return out;
}
