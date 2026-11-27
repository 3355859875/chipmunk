import type { ApiKeyInfo, KeyScope } from "@chipmunk/sdk";
import type { DB } from "../db";
import { newId, nowIso, randomString, sha256 } from "../lib/util";

export const KEY_PREFIX = "sk-chipmunk-";

interface KeyRow {
  id: string;
  user_id: string;
  name: string;
  preview: string;
  key_hash: string;
  scope: KeyScope;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

const toInfo = (r: KeyRow): ApiKeyInfo => ({
  id: r.id,
  name: r.name,
  preview: r.preview,
  scope: r.scope,
  createdAt: r.created_at,
  lastUsedAt: r.last_used_at,
  revokedAt: r.revoked_at,
});

/** Issues a key; the returned `key` is the only time the secret exists in clear. */
export function issueKey(db: DB, userId: string, name: string, scope: KeyScope) {
  const key = KEY_PREFIX + randomString(40);
  const row: KeyRow = {
    id: newId("key"),
    user_id: userId,
    name: name.slice(0, 80),
    preview: key.slice(0, KEY_PREFIX.length + 4),
    key_hash: sha256(key),
    scope,
    created_at: nowIso(),
    last_used_at: null,
    revoked_at: null,
  };
  db.query("INSERT INTO api_keys (id, user_id, name, preview, key_hash, scope, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(row.id, row.user_id, row.name, row.preview, row.key_hash, row.scope, row.created_at);
  return { key, info: toInfo(row) };
}

export function lookupKey(db: DB, key: string): { id: string; userId: string; scope: KeyScope } | null {
  if (!key.startsWith(KEY_PREFIX)) return null;
  const row = db.query("SELECT * FROM api_keys WHERE key_hash = ? AND revoked_at IS NULL").get(sha256(key)) as KeyRow | null;
  if (!row) return null;
  // Record use at most once a minute, to keep reads cheap.
  if (!row.last_used_at || Date.now() - Date.parse(row.last_used_at) > 60_000) {
    db.query("UPDATE api_keys SET last_used_at = ? WHERE id = ?").run(nowIso(), row.id);
  }
  return { id: row.id, userId: row.user_id, scope: row.scope };
}

export const listKeys = (db: DB, userId: string) =>
  (db.query("SELECT * FROM api_keys WHERE user_id = ? ORDER BY created_at DESC").all(userId) as KeyRow[]).map(toInfo);

/** Revokes one of `userId`'s keys; false if there is no such live key. */
export function revokeKey(db: DB, userId: string, keyId: string): boolean {
  const r = db.query("UPDATE api_keys SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL")
    .run(nowIso(), keyId, userId);
  return r.changes > 0;
}
