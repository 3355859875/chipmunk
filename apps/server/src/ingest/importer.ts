import type { ImportResult, SourceType } from "@chipmunk/sdk";
import type { DB } from "../db";
import { ApiError } from "../lib/errors";
import { newId } from "../lib/util";
import { childImages, createDoc, deriveTitle, findByFile, getDoc } from "../store/docs";
import { putFile, sha256Bytes } from "../store/files";
import { EXT_OF, type Extracted, ExtractError, IMAGE_MARKER_RE } from "./types";

/** Markdown made from one import may be at most this big. */
export const MAX_IMPORTED_TEXT = 10 * 1024 * 1024;

export interface ImportSource {
  type: SourceType;
  filename: string | null;
  url: string | null;
  /** The bytes as received, kept so the original can be downloaded; also how repeats are recognised. */
  original: { bytes: Uint8Array; mime: string } | null;
  /** A title the person chose; otherwise one is derived. */
  title: string;
}

const linkText = (s: string) => s.replace(/[[\]\n\r]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
const stem = (name: string | null) => (name ?? "").replace(/\.[^.]+$/, "");

/**
 * Writes an import: the original file, a note with the Markdown, and a
 * document per picture. Each picture's place in the note becomes a link to
 * its document ([图 2：caption](/doc/…)), and the picture's document links
 * back, so the graph joins them. One transaction: all or nothing.
 */
export function saveImport(db: DB, dataDir: string, kbId: string, userId: string, x: Extracted, src: ImportSource): ImportResult {
  const originalSha = src.original ? putFile(db, dataDir, src.original.bytes, src.original.mime) : null;
  if (originalSha) {
    const existing = findByFile(db, kbId, originalSha);
    if (existing) return { doc: getDoc(db, existing)!, images: childImages(db, existing), duplicate: true };
  }

  // A picture on its own is a single image document.
  if (src.type === "image") {
    const id = newId("doc");
    const title = src.title || stem(src.filename) || "图片";
    const doc = createDoc(db, kbId, {
      id, title, filename: src.filename, kind: "image", fileSha: originalSha, sourceType: "image", sourceUrl: src.url,
      content: `![${linkText(title)}](/api/docs/${id}/file)\n`,
    }, userId);
    return { doc, images: [], duplicate: false };
  }

  if (!x.markdown.trim() && !x.images.length) throw new ExtractError("No text or pictures were found in it");
  const parentId = newId("doc");
  const title = (src.title || x.title || deriveTitle(x.markdown, src.filename)).slice(0, 200);

  // Number the pictures in reading order; the same picture twice is one document.
  const order: number[] = [];
  for (const m of x.markdown.matchAll(IMAGE_MARKER_RE)) if (!order.includes(Number(m[1]))) order.push(Number(m[1]));
  x.images.forEach((_, i) => order.includes(i) || order.push(i));
  const bySha = new Map<string, { id: string; n: number }>();
  const plan = order.map((i) => {
    const img = x.images[i]!;
    const sha = sha256Bytes(img.data);
    let slot = bySha.get(sha);
    const first = !slot;
    if (!slot) bySha.set(sha, (slot = { id: newId("doc"), n: bySha.size + 1 }));
    return { i, img, sha, first, ...slot };
  });
  const slotOf = new Map(plan.map((p) => [p.i, p]));

  const markdown = x.markdown.replace(IMAGE_MARKER_RE, (_, i: string) => {
    const p = slotOf.get(Number(i));
    if (!p) return "";
    const alt = linkText(p.img.alt);
    return `[图 ${p.n}${alt ? `：${alt}` : ""}](/doc/${p.id})`;
  });
  if (new TextEncoder().encode(markdown).length > MAX_IMPORTED_TEXT) {
    throw new ApiError(413, "too_large", "The text taken out of this file is over 10 MB; split the file");
  }

  return db.transaction(() => {
    const doc = createDoc(db, kbId, {
      id: parentId, title, content: markdown, filename: src.filename, fileSha: originalSha, sourceType: src.type, sourceUrl: src.url,
    }, userId);
    const images = plan.filter((p) => p.first).map((p) => {
      const fileSha = putFile(db, dataDir, p.img.data, p.img.mime);
      const alt = linkText(p.img.alt);
      const ext = EXT_OF[p.img.mime] ?? "bin";
      return createDoc(db, kbId, {
        id: p.id, kind: "image", parentId, fileSha, sourceType: src.type, sourceUrl: src.url,
        title: `${title.slice(0, 180)} · 图 ${p.n}`,
        filename: `${stem(src.filename) || "image"}-${p.n}.${ext}`,
        content: [`![${alt || `图 ${p.n}`}](/api/docs/${p.id}/file)`, alt, `出自 [${linkText(title)}](/doc/${parentId})`]
          .filter(Boolean).join("\n\n") + "\n",
      }, userId);
    });
    return { doc, images, duplicate: false };
  })();
}
