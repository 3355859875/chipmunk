import type { DocKind, DocumentFull, DocumentSummary, Graph, GraphNode, SearchHit, SourceType } from "@chipmunk/sdk";
import type { DB } from "../db";
import { newId, nowIso } from "../lib/util";
import { readableKbFilter, type Viewer } from "./kbs";

interface DocRow {
  id: string;
  kb_id: string;
  kb_slug: string;
  title: string;
  filename: string | null;
  content: string;
  created_by: string | null;
  creator: string | null;
  created_at: string;
  updated_at: string;
  kind: DocKind;
  parent_id: string | null;
  file_sha: string | null;
  source_type: SourceType | null;
  source_url: string | null;
  file_mime: string | null;
  file_size: number | null;
}

const DOC_SELECT = `
  SELECT d.*, kb.slug AS kb_slug, u.username AS creator, f.mime AS file_mime, f.size AS file_size
  FROM documents d
  JOIN knowledge_bases kb ON kb.id = d.kb_id
  LEFT JOIN users u ON u.id = d.created_by
  LEFT JOIN files f ON f.sha256 = d.file_sha`;

const toSummary = (r: DocRow): DocumentSummary => ({
  id: r.id,
  kbId: r.kb_id,
  title: r.title,
  filename: r.filename,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  createdBy: r.creator ?? "",
  kind: r.kind,
  parentId: r.parent_id,
  sourceType: r.source_type,
  sourceUrl: r.source_url,
  file: r.file_mime ? { mime: r.file_mime, size: r.file_size ?? 0 } : null,
});

export const listDocs = (db: DB, kbId: string) =>
  (db.query(`${DOC_SELECT} WHERE d.kb_id = ? ORDER BY d.updated_at DESC`).all(kbId) as DocRow[]).map(toSummary);

/** The images taken out of a document, in the order they appear in it. */
export const childImages = (db: DB, parentId: string) =>
  (db.query(`${DOC_SELECT} WHERE d.parent_id = ? ORDER BY d.seq`).all(parentId) as DocRow[]).map(toSummary);

/** The stored file behind a document, if any. */
export const docFileSha = (db: DB, id: string) =>
  (db.query("SELECT file_sha FROM documents WHERE id = ?").get(id) as { file_sha: string | null } | null)?.file_sha ?? null;

/** A top-level document in this knowledge base made from the same bytes. */
export const findByFile = (db: DB, kbId: string, sha: string) =>
  (db.query("SELECT id FROM documents WHERE kb_id = ? AND file_sha = ? AND parent_id IS NULL ORDER BY seq LIMIT 1")
    .get(kbId, sha) as { id: string } | null)?.id ?? null;

export function getDoc(db: DB, id: string): DocumentFull | null {
  const r = db.query(`${DOC_SELECT} WHERE d.id = ?`).get(id) as DocRow | null;
  return r ? { ...toSummary(r), content: r.content, kbSlug: r.kb_slug } : null;
}

/** A title from the first Markdown heading, else the file name, else the first line. */
export function deriveTitle(content: string, filename?: string | null): string {
  const h = content.match(/^#\s+(.+?)\s*#*\s*$/m);
  if (h?.[1]) return h[1].slice(0, 200);
  if (filename) return filename.replace(/\.[^.]+$/, "").slice(0, 200);
  return (content.trim().split("\n")[0] ?? "Untitled").slice(0, 200) || "Untitled";
}

export interface NewDoc {
  title: string;
  content: string;
  filename: string | null;
  /** Given when the content must link to this document before it exists. */
  id?: string;
  kind?: DocKind;
  parentId?: string | null;
  fileSha?: string | null;
  sourceType?: SourceType | null;
  sourceUrl?: string | null;
}

export function createDoc(db: DB, kbId: string, d: NewDoc, userId: string) {
  const id = d.id ?? newId("doc"), t = nowIso();
  db.query(`INSERT INTO documents (id, kb_id, title, filename, content, created_by, created_at, updated_at,
                                   kind, parent_id, file_sha, source_type, source_url)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, kbId, d.title, d.filename, d.content, userId, t, t, d.kind ?? "note", d.parentId ?? null, d.fileSha ?? null,
      d.sourceType ?? null, d.sourceUrl ?? null);
  return getDoc(db, id)!;
}

export function updateDoc(db: DB, id: string, patch: { title?: string; content?: string }) {
  const cur = getDoc(db, id);
  if (!cur) return null;
  db.query("UPDATE documents SET title = ?, content = ?, updated_at = ? WHERE id = ?")
    .run(patch.title ?? cur.title, patch.content ?? cur.content, nowIso(), id);
  return getDoc(db, id);
}

export const deleteDoc = (db: DB, id: string) => db.query("DELETE FROM documents WHERE id = ?").run(id).changes > 0;

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => "\\" + c);

/** A window of `text` around the first `needle`, the hit wrapped in «». */
function makeSnippet(text: string, needle: string, radius = 40): string {
  const i = text.toLowerCase().indexOf(needle.toLowerCase());
  if (i < 0) return text.slice(0, radius * 2) + (text.length > radius * 2 ? "…" : "");
  const start = Math.max(0, i - radius), end = Math.min(text.length, i + needle.length + radius);
  return (start > 0 ? "…" : "") + text.slice(start, i) + "«" + text.slice(i, i + needle.length) + "»"
    + text.slice(i + needle.length, end) + (end < text.length ? "…" : "");
}

/**
 * Full-text search over the notes `viewer` may read (images have little text
 * of their own until captioning; their documents are found instead). Queries of 3+
 * characters use the trigram index; shorter ones (common in Chinese) fall
 * back to a substring scan.
 */
export function search(db: DB, viewer: Viewer, q: string, opts: { kbId?: string; limit: number }): SearchHit[] {
  const query = q.trim().replace(/\s+/g, " ");
  if (!query) return [];
  const acl = readableKbFilter(viewer);
  const kbSql = opts.kbId ? "AND d.kb_id = ?" : "";
  const kbParams = opts.kbId ? [opts.kbId] : [];

  if ([...query].length >= 3) {
    // Each whitespace-separated term must appear; quotes make them literal.
    const match = query.split(" ").filter((t) => [...t].length >= 3).map((t) => `"${t.replace(/"/g, '""')}"`).join(" AND ");
    if (match) {
      const rows = db.query(`
        SELECT d.id, d.kb_id, kb.slug AS kb_slug, d.title,
               snippet(documents_fts, 1, '«', '»', '…', 24) AS snip, bm25(documents_fts, 5.0, 1.0) AS rank
        FROM documents_fts
        JOIN documents d ON d.seq = documents_fts.rowid
        JOIN knowledge_bases kb ON kb.id = d.kb_id
        WHERE documents_fts MATCH ? AND d.kind = 'note' AND ${acl.sql} ${kbSql}
        ORDER BY rank LIMIT ?`).all(match, ...acl.params, ...kbParams, opts.limit) as
        { id: string; kb_id: string; kb_slug: string; title: string; snip: string; rank: number }[];
      return rows.map((r) => ({ docId: r.id, kbId: r.kb_id, kbSlug: r.kb_slug, title: r.title, snippet: r.snip, score: -r.rank }));
    }
  }

  const like = `%${escapeLike(query)}%`;
  const rows = db.query(`
    SELECT d.id, d.kb_id, kb.slug AS kb_slug, d.title, d.content
    FROM documents d JOIN knowledge_bases kb ON kb.id = d.kb_id
    WHERE (d.title LIKE ? ESCAPE '\\' OR d.content LIKE ? ESCAPE '\\') AND d.kind = 'note' AND ${acl.sql} ${kbSql}
    ORDER BY (d.title LIKE ? ESCAPE '\\') DESC, d.updated_at DESC LIMIT ?`)
    .all(like, like, ...acl.params, ...kbParams, like, opts.limit) as
    { id: string; kb_id: string; kb_slug: string; title: string; content: string }[];
  return rows.map((r) => ({
    docId: r.id, kbId: r.kb_id, kbSlug: r.kb_slug, title: r.title, snippet: makeSnippet(r.content, query), score: 0,
  }));
}

const WIKILINK = /\[\[([^\]|#\n]+)(?:#[^\]|\n]*)?(?:\|[^\]\n]*)?\]\]/g;

/** `[[Target]]`, `[[Target|label]]` and `[[Target#heading]]` targets in `content`. */
export function wikilinks(content: string): string[] {
  return [...content.matchAll(WIKILINK)].map((m) => m[1]!.trim()).filter(Boolean);
}

const DOC_LINK = /\]\(\/doc\/(doc_[A-Za-z0-9]+)\)/g;

/** Ids in Markdown links to other documents, `[text](/doc/doc_…)` — how imports link to their images. */
export const docLinks = (content: string) => [...content.matchAll(DOC_LINK)].map((m) => m[1]!);

/**
 * The note graph, Obsidian style: a node per readable document, an edge per
 * [[wikilink]] or link to /doc/<id>, and a faint "ghost" node for each
 * [[link]] to a missing note. [[Links]] resolve to a title in the same
 * knowledge base first, then any other. Images are nodes too (kind "image");
 * the web app hides them unless asked.
 */
export function buildGraph(db: DB, viewer: Viewer, kbId?: string): Graph {
  const acl = readableKbFilter(viewer);
  const docs = db.query(`SELECT d.id, d.kb_id, d.title, d.content, d.kind FROM documents d
                         WHERE ${acl.sql} ${kbId ? "AND d.kb_id = ?" : ""}`)
    .all(...acl.params, ...(kbId ? [kbId] : [])) as { id: string; kb_id: string; title: string; content: string; kind: DocKind }[];

  const nodes = new Map<string, GraphNode>();
  const byTitle = new Map<string, { id: string; kb_id: string }[]>();
  for (const d of docs) {
    nodes.set(d.id, { id: d.id, title: d.title, kbId: d.kb_id, ghost: false, degree: 0, kind: d.kind });
    if (d.kind !== "note") continue; // [[links]] name notes
    const k = d.title.toLowerCase();
    byTitle.set(k, [...(byTitle.get(k) ?? []), d]);
  }

  const seen = new Set<string>();
  const links: Graph["links"] = [];
  const link = (from: string, to: string) => {
    if (to === from) return;
    const key = from < to ? `${from}|${to}` : `${to}|${from}`;
    if (seen.has(key)) return;
    seen.add(key);
    links.push({ source: from, target: to });
    nodes.get(from)!.degree++;
    nodes.get(to)!.degree++;
  };
  for (const d of docs) {
    for (const target of wikilinks(d.content)) {
      const cands = byTitle.get(target.toLowerCase()) ?? [];
      const hit = cands.find((c) => c.kb_id === d.kb_id) ?? cands[0];
      let to: string;
      if (hit) to = hit.id;
      else {
        to = `ghost:${target.toLowerCase()}`;
        if (!nodes.has(to)) nodes.set(to, { id: to, title: target, kbId: null, ghost: true, degree: 0, kind: "note" });
      }
      link(d.id, to);
    }
    // Links by id only count when the target is readable here too.
    for (const id of docLinks(d.content)) if (nodes.has(id)) link(d.id, id);
  }
  return { nodes: [...nodes.values()], links };
}
