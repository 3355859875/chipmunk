import type { AuditEntry } from "@chipmunk/sdk";
import { getConnInfo } from "hono/bun";
import type { Ctx } from "../context";
import type { DB } from "../db";
import { nowIso } from "./util";

export function clientIp(c: Ctx): string {
  try {
    return getConnInfo(c).remote.address ?? "unknown";
  } catch {
    return "unknown";
  }
}

export interface AuditFields {
  kbId?: string | null;
  target?: string | null;
  detail?: Record<string, unknown>;
  /** Who did it, when there is no signed-in principal yet (sign-in, setup). */
  actor?: { id: string | null; name: string };
  /** How it came in, when there is no principal; defaults to "session" for a known actor, else "anonymous". */
  via?: AuditEntry["via"];
}

/** Appends one entry for the request in `c`. Never throws into the request. */
export function audit(c: Ctx, action: string, f: AuditFields = {}) {
  // An explicit actor (sign-in, setup, CLI token exchange) is not the caller's
  // principal, which may be some other session still in the browser.
  const p = f.actor ? null : c.get("principal");
  const actor = f.actor ?? (p ? { id: p.user.id, name: p.user.username } : null);
  const via = p?.via ?? f.via ?? (f.actor?.id ? "session" : "anonymous");
  try {
    c.get("deps").db.query(`INSERT INTO audit_log (at, actor_id, actor_name, via, key_id, action, kb_id, target, detail, ip)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(nowIso(), actor?.id ?? null, actor?.name ?? null, via, p?.keyId ?? null, action, f.kbId ?? null,
        f.target ?? null, f.detail ? JSON.stringify(f.detail) : null, clientIp(c));
  } catch (e) {
    console.error("audit write failed", e);
  }
}

export interface AuditQuery {
  actor?: string;
  /** An exact action, or a prefix ending in "." such as "kb." */
  action?: string;
  kbId?: string;
  from?: string;
  to?: string;
  /** Entries older than this id (for paging backwards). */
  before?: number;
  limit: number;
}

interface AuditRow {
  id: number;
  at: string;
  actor_id: string | null;
  actor_name: string | null;
  via: AuditEntry["via"];
  key_id: string | null;
  action: string;
  kb_id: string | null;
  kb_name: string | null;
  target: string | null;
  detail: string | null;
  ip: string | null;
}

const toEntry = (r: AuditRow): AuditEntry => ({
  id: r.id,
  at: r.at,
  actor: r.actor_name === null && r.actor_id === null ? null : { id: r.actor_id, name: r.actor_name ?? "" },
  via: r.via,
  keyId: r.key_id,
  action: r.action,
  kb: r.kb_id ? { id: r.kb_id, name: r.kb_name } : null,
  target: r.target,
  detail: r.detail ? (JSON.parse(r.detail) as Record<string, unknown>) : null,
  ip: r.ip,
});

export function queryAudit(db: DB, q: AuditQuery): { entries: AuditEntry[]; next: number | null } {
  const where: string[] = [], params: (string | number)[] = [];
  if (q.actor) { where.push("(a.actor_id = ? OR a.actor_name = ?)"); params.push(q.actor, q.actor); }
  if (q.action) {
    if (q.action.endsWith(".")) { where.push("a.action LIKE ? ESCAPE '\\'"); params.push(q.action.replace(/[\\%_]/g, "\\$&") + "%"); }
    else { where.push("a.action = ?"); params.push(q.action); }
  }
  if (q.kbId) { where.push("a.kb_id = ?"); params.push(q.kbId); }
  if (q.from) { where.push("a.at >= ?"); params.push(q.from); }
  if (q.to) { where.push("a.at < ?"); params.push(q.to); }
  if (q.before) { where.push("a.id < ?"); params.push(q.before); }
  const rows = db.query(`
    SELECT a.*, kb.name AS kb_name FROM audit_log a LEFT JOIN knowledge_bases kb ON kb.id = a.kb_id
    ${where.length ? "WHERE " + where.join(" AND ") : ""}
    ORDER BY a.id DESC LIMIT ?`).all(...params, q.limit + 1) as AuditRow[];
  const more = rows.length > q.limit;
  const page = rows.slice(0, q.limit).map(toEntry);
  return { entries: page, next: more ? page[page.length - 1]!.id : null };
}

/** Removes entries older than `days`; 0 keeps everything. Returns how many went. */
export function purgeAudit(db: DB, days: number): number {
  if (days <= 0) return 0;
  const cutoff = new Date(Date.now() - days * 86400_000).toISOString();
  return db.query("DELETE FROM audit_log WHERE at < ?").run(cutoff).changes;
}
