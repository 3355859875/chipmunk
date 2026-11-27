import type { DB } from "../db";
import type { GrantRequest } from "./keys";
import { USER_CODE_ALPHABET, inSeconds, isPast, nowIso, pkceS256, randomString, safeEqual, sha256 } from "../lib/util";

export const AUTH_CODE_TTL_S = 120;
export const DEVICE_TTL_S = 600;
export const DEVICE_INTERVAL_S = 3;

// ---- Browser login: loopback redirect + PKCE (RFC 8252 / RFC 7636) ----

const refsJson = (g: GrantRequest) => (g.kbRefs ? JSON.stringify(g.kbRefs) : null);
const grantOf = (r: { scope: GrantRequest["scope"]; kb_refs: string | null; ttl_days: number | null }): GrantRequest =>
  ({ scope: r.scope, kbRefs: r.kb_refs ? (JSON.parse(r.kb_refs) as string[]) : null, ttlDays: r.ttl_days });

export function createAuthCode(db: DB, userId: string, challenge: string, keyName: string, grant: GrantRequest) {
  const code = randomString(43);
  db.query(`INSERT INTO auth_codes (code_hash, user_id, challenge, key_name, scope, kb_refs, ttl_days, expires_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(sha256(code), userId, challenge, keyName, grant.scope, refsJson(grant), grant.ttlDays, inSeconds(AUTH_CODE_TTL_S));
  return code;
}

/** Spends a code once. Returns what the key should be, or why it may not be issued. */
export function redeemAuthCode(db: DB, code: string, verifier: string):
  | { ok: true; userId: string; keyName: string; grant: GrantRequest }
  | { ok: false; error: "invalid_grant" } {
  const hash = sha256(code);
  const row = db.query("SELECT * FROM auth_codes WHERE code_hash = ?").get(hash) as
    | { user_id: string; challenge: string; key_name: string; scope: GrantRequest["scope"]; kb_refs: string | null;
        ttl_days: number | null; expires_at: string; used_at: string | null }
    | null;
  if (!row || row.used_at || isPast(row.expires_at)) return { ok: false, error: "invalid_grant" };
  // Mark spent before checking the verifier: a wrong guess burns the code too.
  db.query("UPDATE auth_codes SET used_at = ? WHERE code_hash = ?").run(nowIso(), hash);
  if (!safeEqual(pkceS256(verifier), row.challenge)) return { ok: false, error: "invalid_grant" };
  return { ok: true, userId: row.user_id, keyName: row.key_name, grant: grantOf(row) };
}

// ---- Device login (RFC 8628 style) ----

interface DeviceRow {
  device_hash: string;
  user_code: string;
  key_name: string;
  scope: GrantRequest["scope"];
  kb_refs: string | null;
  ttl_days: number | null;
  status: "pending" | "approved" | "denied" | "consumed";
  user_id: string | null;
  expires_at: string;
  last_poll_at: string | null;
}

export const normalizeUserCode = (s: string) => s.toUpperCase().replace(/[^A-Z]/g, "");
const formatUserCode = (s: string) => `${s.slice(0, 4)}-${s.slice(4)}`;

export function startDevice(db: DB, keyName: string, grant: GrantRequest) {
  const deviceCode = randomString(43);
  const userCode = randomString(8, USER_CODE_ALPHABET);
  db.query(`INSERT INTO device_codes (device_hash, user_code, key_name, scope, kb_refs, ttl_days, status, created_at, expires_at)
            VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`)
    .run(sha256(deviceCode), userCode, keyName, grant.scope, refsJson(grant), grant.ttlDays, nowIso(), inSeconds(DEVICE_TTL_S));
  return { deviceCode, userCode: formatUserCode(userCode) };
}

/** The pending request a user is about to approve, by the code they typed. */
export function findPendingDevice(db: DB, userCode: string) {
  const row = db.query("SELECT * FROM device_codes WHERE user_code = ?").get(normalizeUserCode(userCode)) as DeviceRow | null;
  if (!row || row.status !== "pending" || isPast(row.expires_at)) return null;
  const g = grantOf(row);
  return { userCode: formatUserCode(row.user_code), keyName: row.key_name, scope: g.scope, kbs: g.kbRefs, ttlDays: g.ttlDays };
}

export function decideDevice(db: DB, userCode: string, userId: string, approve: boolean): boolean {
  const r = db.query(`UPDATE device_codes SET status = ?, user_id = ?
                      WHERE user_code = ? AND status = 'pending' AND expires_at > ?`)
    .run(approve ? "approved" : "denied", userId, normalizeUserCode(userCode), nowIso());
  return r.changes > 0;
}

export type PollResult =
  | { ok: true; userId: string; keyName: string; grant: GrantRequest }
  | { ok: false; error: "authorization_pending" | "slow_down" | "access_denied" | "expired_token" | "invalid_grant" };

export function pollDevice(db: DB, deviceCode: string): PollResult {
  const hash = sha256(deviceCode);
  const row = db.query("SELECT * FROM device_codes WHERE device_hash = ?").get(hash) as DeviceRow | null;
  if (!row || row.status === "consumed") return { ok: false, error: "invalid_grant" };
  if (isPast(row.expires_at)) return { ok: false, error: "expired_token" };
  if (row.status === "denied") return { ok: false, error: "access_denied" };
  const tooSoon = row.last_poll_at && Date.now() - Date.parse(row.last_poll_at) < (DEVICE_INTERVAL_S - 0.5) * 1000;
  db.query("UPDATE device_codes SET last_poll_at = ? WHERE device_hash = ?").run(nowIso(), hash);
  if (row.status === "pending") return { ok: false, error: tooSoon ? "slow_down" : "authorization_pending" };
  // approved: hand out exactly once
  const r = db.query("UPDATE device_codes SET status = 'consumed' WHERE device_hash = ? AND status = 'approved'").run(hash);
  if (r.changes === 0 || !row.user_id) return { ok: false, error: "invalid_grant" };
  return { ok: true, userId: row.user_id, keyName: row.key_name, grant: grantOf(row) };
}
