import type { DB } from "../db";
import { inSeconds, isPast, nowIso, randomString, sha256 } from "../lib/util";

export const SESSION_COOKIE = "chipmunk_session";
export const SESSION_TTL_S = 30 * 24 * 3600;

/** Creates a session and returns the cookie value (only its hash is stored). */
export function createSession(db: DB, userId: string, userAgent: string | null) {
  const token = randomString(43);
  db.query("INSERT INTO sessions (id_hash, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)")
    .run(sha256(token), userId, nowIso(), inSeconds(SESSION_TTL_S), userAgent?.slice(0, 200) ?? null);
  return token;
}

export function sessionUserId(db: DB, token: string): { userId: string; idHash: string } | null {
  const idHash = sha256(token);
  const row = db.query("SELECT user_id, expires_at FROM sessions WHERE id_hash = ?").get(idHash) as
    | { user_id: string; expires_at: string }
    | null;
  if (!row) return null;
  if (isPast(row.expires_at)) {
    db.query("DELETE FROM sessions WHERE id_hash = ?").run(idHash);
    return null;
  }
  return { userId: row.user_id, idHash };
}

export const deleteSession = (db: DB, idHash: string) => db.query("DELETE FROM sessions WHERE id_hash = ?").run(idHash);
export const deleteUserSessions = (db: DB, userId: string) => db.query("DELETE FROM sessions WHERE user_id = ?").run(userId);
