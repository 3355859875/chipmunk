import type { KbGroupGrant, KbMember, KbRole, KnowledgeBase } from "@chipmunk/sdk";
import type { DB } from "../db";
import { newId, nowIso } from "../lib/util";
import type { UserRow } from "./users";

/**
 * Who is looking. A user's access comes from their own role and their
 * groups; an API key can narrow it further to a set of knowledge bases.
 */
export interface Viewer {
  user: UserRow;
  /** Set when the caller's key is limited to the knowledge bases listed for it. */
  limitKeyId: string | null;
}

export const RANKS: KbRole[] = ["reader", "editor", "manager"];
const roleOf = (rank: number): KbRole => RANKS[Math.min(Math.max(rank, 1), 3) - 1]!;
export const canEdit = (access: KbRole) => access === "editor" || access === "manager";

interface KbRow {
  id: string;
  slug: string;
  name: string;
  description: string;
  created_at: string;
  doc_count: number;
  rank: number | null;
}

const toKb = (r: KbRow, admin: boolean): KnowledgeBase => ({
  id: r.id,
  slug: r.slug,
  name: r.name,
  description: r.description,
  createdAt: r.created_at,
  docCount: r.doc_count,
  access: admin ? "manager" : roleOf(r.rank ?? 1),
});

/** SQL fragment + params restricting `col` (a knowledge-base id) to what `v` may read. */
export function readableKbFilter(v: Viewer, col = "d.kb_id"): { sql: string; params: string[] } {
  const parts: string[] = [], params: string[] = [];
  if (v.user.role !== "admin") {
    parts.push(`${col} IN (SELECT kb_id FROM kb_access WHERE user_id = ?)`);
    params.push(v.user.id);
  }
  if (v.limitKeyId) {
    parts.push(`${col} IN (SELECT kb_id FROM api_key_kbs WHERE key_id = ?)`);
    params.push(v.limitKeyId);
  }
  return { sql: parts.length ? parts.join(" AND ") : "1 = 1", params };
}

function selectKbs(db: DB, v: Viewer, where: string, params: string[]): KbRow[] {
  const acl = readableKbFilter(v, "kb.id");
  return db.query(`
    SELECT kb.*, a.rank AS rank, (SELECT COUNT(*) FROM documents d WHERE d.kb_id = kb.id AND d.kind = 'note') AS doc_count
    FROM knowledge_bases kb
    LEFT JOIN kb_access a ON a.kb_id = kb.id AND a.user_id = ?
    WHERE ${acl.sql} AND ${where}
    ORDER BY kb.name`).all(v.user.id, ...acl.params, ...params) as KbRow[];
}

/** Knowledge bases `v` may read. */
export const listKbsFor = (db: DB, v: Viewer) =>
  selectKbs(db, v, "1 = 1", []).map((r) => toKb(r, v.user.role === "admin"));

/** Finds a knowledge base by id or slug, as `v` sees it; null when missing or not readable. */
export function getKbFor(db: DB, v: Viewer, ref: string): KnowledgeBase | null {
  const r = selectKbs(db, v, "(kb.id = ? OR kb.slug = ?)", [ref, ref])[0];
  return r ? toKb(r, v.user.role === "admin") : null;
}

export function createKb(db: DB, kb: { slug: string; name: string; description: string }, createdBy: string) {
  const id = newId("kb");
  db.query("INSERT INTO knowledge_bases (id, slug, name, description, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(id, kb.slug, kb.name, kb.description, createdBy, nowIso());
  return id;
}

export function updateKb(db: DB, id: string, patch: { name?: string; description?: string }) {
  if (patch.name !== undefined) db.query("UPDATE knowledge_bases SET name = ? WHERE id = ?").run(patch.name, id);
  if (patch.description !== undefined) db.query("UPDATE knowledge_bases SET description = ? WHERE id = ?").run(patch.description, id);
}

export const deleteKb = (db: DB, id: string) => db.query("DELETE FROM knowledge_bases WHERE id = ?").run(id);
export const slugTaken = (db: DB, slug: string) => !!db.query("SELECT 1 FROM knowledge_bases WHERE slug = ?").get(slug);

export const listMembers = (db: DB, kbId: string) =>
  db.query(`SELECT m.user_id AS userId, u.username, u.display_name AS displayName, m.role
            FROM kb_members m JOIN users u ON u.id = m.user_id
            WHERE m.kb_id = ? ORDER BY u.username`).all(kbId) as KbMember[];

export function setMember(db: DB, kbId: string, userId: string, role: KbRole | null) {
  if (role === null) db.query("DELETE FROM kb_members WHERE kb_id = ? AND user_id = ?").run(kbId, userId);
  else db.query(`INSERT INTO kb_members (kb_id, user_id, role) VALUES (?, ?, ?)
                 ON CONFLICT (kb_id, user_id) DO UPDATE SET role = excluded.role`).run(kbId, userId, role);
}

export const listGroupGrants = (db: DB, kbId: string) =>
  db.query(`SELECT g.group_id AS groupId, gr.name, g.role,
                   (SELECT COUNT(*) FROM group_members gm WHERE gm.group_id = g.group_id) AS memberCount
            FROM kb_group_grants g JOIN groups gr ON gr.id = g.group_id
            WHERE g.kb_id = ? ORDER BY gr.name`).all(kbId) as KbGroupGrant[];

export function setGroupGrant(db: DB, kbId: string, groupId: string, role: KbRole | null) {
  if (role === null) db.query("DELETE FROM kb_group_grants WHERE kb_id = ? AND group_id = ?").run(kbId, groupId);
  else db.query(`INSERT INTO kb_group_grants (kb_id, group_id, role) VALUES (?, ?, ?)
                 ON CONFLICT (kb_id, group_id) DO UPDATE SET role = excluded.role`).run(kbId, groupId, role);
}
