import type { ApiKeyInfo, KeyScope } from "@chipmunk/sdk";
import type { DB } from "../db";
import { inSeconds, isPast, newId, nowIso, randomString, sha256 } from "../lib/util";

export const KEY_PREFIX = "sk-chipmunk-";
export const MAX_KEY_TTL_DAYS = 3650;

/** What a key may do: its scope, the knowledge bases it may reach (null = all the user can), its lifetime. */
export interface KeyGrant {
  scope: KeyScope;
  kbIds: string[] | null;
  ttlDays: number | null;
}

/** A key request as sent by the web or the CLI: knowledge bases by id or slug, still unresolved. */
export interface GrantRequest {
  scope: KeyScope;
  kbRefs: string[] | null;
  ttlDays: number | null;
}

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
  expires_at: string | null;
  kb_limited: number;
}

function toInfo(db: DB, r: KeyRow): ApiKeyInfo {
  const kbs = r.kb_limited
    ? db.query(`SELECT kb.id, kb.slug, kb.name FROM api_key_kbs k JOIN knowledge_bases kb ON kb.id = k.kb_id
                WHERE k.key_id = ? ORDER BY kb.name`).all(r.id) as { id: string; slug: string; name: string }[]
    : null;
  return {
    id: r.id,
    name: r.name,
    preview: r.preview,
    scope: r.scope,
    kbs,
    createdAt: r.created_at,
    lastUsedAt: r.last_used_at,
    expiresAt: r.expires_at,
    revokedAt: r.revoked_at,
  };
}

/** Issues a key; the returned `key` is the only time the secret exists in clear. */
export function issueKey(db: DB, userId: string, name: string, grant: KeyGrant) {
  const key = KEY_PREFIX + randomString(40);
  const id = newId("key");
  const expiresAt = grant.ttlDays ? inSeconds(grant.ttlDays * 86400) : null;
  db.transaction(() => {
    db.query(`INSERT INTO api_keys (id, user_id, name, preview, key_hash, scope, created_at, expires_at, kb_limited)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, userId, name.slice(0, 80), key.slice(0, KEY_PREFIX.length + 4), sha256(key), grant.scope, nowIso(),
        expiresAt, grant.kbIds ? 1 : 0);
    for (const kbId of grant.kbIds ?? []) db.query("INSERT OR IGNORE INTO api_key_kbs (key_id, kb_id) VALUES (?, ?)").run(id, kbId);
  })();
  return { key, info: getKeyInfo(db, id)! };
}

export function getKeyInfo(db: DB, id: string): ApiKeyInfo | null {
  const r = db.query("SELECT * FROM api_keys WHERE id = ?").get(id) as KeyRow | null;
  return r ? toInfo(db, r) : null;
}

export type KeyLookup =
  | { ok: true; id: string; userId: string; scope: KeyScope; kbLimited: boolean }
  | { ok: false; reason: "invalid" | "expired" };

export function lookupKey(db: DB, key: string): KeyLookup {
  if (!key.startsWith(KEY_PREFIX)) return { ok: false, reason: "invalid" };
  const row = db.query("SELECT * FROM api_keys WHERE key_hash = ? AND revoked_at IS NULL").get(sha256(key)) as KeyRow | null;
  if (!row) return { ok: false, reason: "invalid" };
  if (row.expires_at && isPast(row.expires_at)) return { ok: false, reason: "expired" };
  // Record use at most once a minute, to keep reads cheap.
  if (!row.last_used_at || Date.now() - Date.parse(row.last_used_at) > 60_000) {
    db.query("UPDATE api_keys SET last_used_at = ? WHERE id = ?").run(nowIso(), row.id);
  }
  return { ok: true, id: row.id, userId: row.user_id, scope: row.scope, kbLimited: !!row.kb_limited };
}

export const listKeys = (db: DB, userId: string) =>
  (db.query("SELECT * FROM api_keys WHERE user_id = ? ORDER BY created_at DESC").all(userId) as KeyRow[]).map((r) => toInfo(db, r));

/** Revokes one of `userId`'s keys; false if there is no such live key. */
export function revokeKey(db: DB, userId: string, keyId: string): boolean {
  const r = db.query("UPDATE api_keys SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL")
    .run(nowIso(), keyId, userId);
  return r.changes > 0;
}
