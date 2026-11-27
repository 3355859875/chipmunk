import type { DirectoryUser, Group } from "@chipmunk/sdk";
import type { DB } from "../db";
import { newId, nowIso } from "../lib/util";

interface GroupRow {
  id: string;
  name: string;
  description: string;
  created_at: string;
  member_count: number;
}

const toGroup = (r: GroupRow): Group => ({
  id: r.id,
  name: r.name,
  description: r.description,
  createdAt: r.created_at,
  memberCount: r.member_count,
});

const GROUP_SELECT = `SELECT g.*, (SELECT COUNT(*) FROM group_members m WHERE m.group_id = g.id) AS member_count FROM groups g`;

export const listGroups = (db: DB) => (db.query(`${GROUP_SELECT} ORDER BY g.name`).all() as GroupRow[]).map(toGroup);

export function getGroup(db: DB, id: string): Group | null {
  const r = db.query(`${GROUP_SELECT} WHERE g.id = ?`).get(id) as GroupRow | null;
  return r ? toGroup(r) : null;
}

export const groupNameTaken = (db: DB, name: string, exceptId = "") =>
  !!db.query("SELECT 1 FROM groups WHERE name = ? AND id != ?").get(name, exceptId);

export function createGroup(db: DB, g: { name: string; description: string }) {
  const id = newId("grp");
  db.query("INSERT INTO groups (id, name, description, created_at) VALUES (?, ?, ?, ?)").run(id, g.name, g.description, nowIso());
  return getGroup(db, id)!;
}

export function updateGroup(db: DB, id: string, patch: { name?: string; description?: string }) {
  if (patch.name !== undefined) db.query("UPDATE groups SET name = ? WHERE id = ?").run(patch.name, id);
  if (patch.description !== undefined) db.query("UPDATE groups SET description = ? WHERE id = ?").run(patch.description, id);
  return getGroup(db, id);
}

export const deleteGroup = (db: DB, id: string) => db.query("DELETE FROM groups WHERE id = ?").run(id).changes > 0;

export const listGroupMembers = (db: DB, groupId: string) =>
  db.query(`SELECT u.id, u.username, u.display_name AS displayName FROM group_members m JOIN users u ON u.id = m.user_id
            WHERE m.group_id = ? ORDER BY u.username`).all(groupId) as DirectoryUser[];

/** Adds or removes; returns whether anything changed. */
export function setGroupMember(db: DB, groupId: string, userId: string, member: boolean): boolean {
  const r = member
    ? db.query("INSERT OR IGNORE INTO group_members (group_id, user_id) VALUES (?, ?)").run(groupId, userId)
    : db.query("DELETE FROM group_members WHERE group_id = ? AND user_id = ?").run(groupId, userId);
  return r.changes > 0;
}

export const groupsOfUser = (db: DB, userId: string) =>
  db.query(`SELECT g.id, g.name FROM group_members m JOIN groups g ON g.id = m.group_id
            WHERE m.user_id = ? ORDER BY g.name`).all(userId) as { id: string; name: string }[];

/** Active users, for pickers in member dialogs. */
export const directoryUsers = (db: DB) =>
  db.query(`SELECT id, username, display_name AS displayName FROM users WHERE disabled_at IS NULL ORDER BY username`)
    .all() as DirectoryUser[];
