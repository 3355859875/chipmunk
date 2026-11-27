import type { KbMember, KbRole, KnowledgeBase } from "@chipmunk/sdk";
import type { DB } from "../db";
import { newId, nowIso } from "../lib/util";
import type { UserRow } from "./users";

interface KbRow {
  id: string;
  slug: string;
  name: string;
  description: string;
  created_at: string;
  doc_count: number;
  access: KbRole | null;
}

const toKb = (r: KbRow, admin: boolean): KnowledgeBase => ({
  id: r.id,
  slug: r.slug,
  name: r.name,
  description: r.description,
  createdAt: r.created_at,
  docCount: r.doc_count,
  access: admin ? "editor" : (r.access ?? "reader"),
});

const KB_SELECT = `
  SELECT kb.*, m.role AS access,
         (SELECT COUNT(*) FROM documents d WHERE d.kb_id = kb.id) AS doc_count
  FROM knowledge_bases kb
  LEFT JOIN kb_members m ON m.kb_id = kb.id AND m.user_id = ?`;

/** Knowledge bases `user` may read: all of them for admins, else those they are a member of. */
export function listKbsFor(db: DB, user: UserRow): KnowledgeBase[] {
  const admin = user.role === "admin";
  const rows = db.query(`${KB_SELECT} ${admin ? "" : "WHERE m.role IS NOT NULL"} ORDER BY kb.name`).all(user.id) as KbRow[];
  return rows.map((r) => toKb(r, admin));
}

/** Finds a knowledge base by id or slug, as `user` sees it; null when missing or not readable. */
export function getKbFor(db: DB, user: UserRow, ref: string): KnowledgeBase | null {
  const r = db.query(`${KB_SELECT} WHERE kb.id = ? OR kb.slug = ?`).get(user.id, ref, ref) as KbRow | null;
  if (!r) return null;
  if (user.role !== "admin" && !r.access) return null;
  return toKb(r, user.role === "admin");
}

/** SQL fragment + params restricting `alias.kb_id` to what `user` may read. */
export function readableKbFilter(user: UserRow, alias = "d"): { sql: string; params: string[] } {
  if (user.role === "admin") return { sql: "1 = 1", params: [] };
  return { sql: `${alias}.kb_id IN (SELECT kb_id FROM kb_members WHERE user_id = ?)`, params: [user.id] };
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
  db.query(`SELECT m.user_id AS userId, u.username, m.role FROM kb_members m JOIN users u ON u.id = m.user_id
            WHERE m.kb_id = ? ORDER BY u.username`).all(kbId) as KbMember[];

export function setMember(db: DB, kbId: string, userId: string, role: KbRole | null) {
  if (role === null) db.query("DELETE FROM kb_members WHERE kb_id = ? AND user_id = ?").run(kbId, userId);
  else db.query(`INSERT INTO kb_members (kb_id, user_id, role) VALUES (?, ?, ?)
                 ON CONFLICT (kb_id, user_id) DO UPDATE SET role = excluded.role`).run(kbId, userId, role);
}
