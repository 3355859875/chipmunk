import type { Role, User } from "@chipmunk/sdk";
import type { DB } from "../db";
import { newId, nowIso } from "../lib/util";

export interface UserRow {
  id: string;
  username: string;
  display_name: string;
  password_hash: string;
  role: Role;
  created_at: string;
  disabled_at: string | null;
}

export const toUser = (r: UserRow): User => ({
  id: r.id,
  username: r.username,
  displayName: r.display_name,
  role: r.role,
  createdAt: r.created_at,
  disabled: r.disabled_at !== null,
});

export const countUsers = (db: DB) => (db.query("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n;
export const countActiveAdmins = (db: DB) =>
  (db.query("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND disabled_at IS NULL").get() as { n: number }).n;

export const getUser = (db: DB, id: string) => db.query("SELECT * FROM users WHERE id = ?").get(id) as UserRow | null;
export const findUserByName = (db: DB, username: string) =>
  db.query("SELECT * FROM users WHERE username = ?").get(username) as UserRow | null;
export const listUsers = (db: DB) => db.query("SELECT * FROM users ORDER BY created_at").all() as UserRow[];

export async function createUser(db: DB, u: { username: string; displayName?: string; password: string; role: Role }) {
  const row: UserRow = {
    id: newId("usr"),
    username: u.username,
    display_name: u.displayName?.trim() || u.username,
    password_hash: await Bun.password.hash(u.password),
    role: u.role,
    created_at: nowIso(),
    disabled_at: null,
  };
  db.query(
    "INSERT INTO users (id, username, display_name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).run(row.id, row.username, row.display_name, row.password_hash, row.role, row.created_at);
  return row;
}

export async function setPassword(db: DB, id: string, password: string) {
  db.query("UPDATE users SET password_hash = ? WHERE id = ?").run(await Bun.password.hash(password), id);
}

// A real hash to check against when the username does not exist, so a
// wrong username takes as long as a wrong password.
let dummyHash: Promise<string> | null = null;
export async function verifyLogin(db: DB, username: string, password: string): Promise<UserRow | null> {
  const row = findUserByName(db, username);
  if (!row) {
    dummyHash ??= Bun.password.hash("chipmunk-dummy-password");
    await Bun.password.verify(password, await dummyHash);
    return null;
  }
  return (await Bun.password.verify(password, row.password_hash)) ? row : null;
}
