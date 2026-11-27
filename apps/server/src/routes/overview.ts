import { Hono } from "hono";
import type { AuditEntry, Overview } from "@chipmunk/sdk";
import { requireSession, viewerOf } from "../auth";
import type { AppEnv } from "../context";
import { queryAudit } from "../lib/audit";
import { readableKbFilter } from "../store/kbs";

/** Numbers and recent activity for the overview page, as the signed-in user may see them. */
export const overview = new Hono<AppEnv>();

const count = (row: unknown) => (row as { n: number }).n;

overview.get("/overview", (c) => {
  const p = requireSession(c);
  const { db } = c.get("deps");
  const v = viewerOf(p);
  const acl = readableKbFilter(v, "kb.id");
  const docAcl = readableKbFilter(v, "d.kb_id");
  const weekAgo = new Date(Date.now() - 7 * 86400_000).toISOString();
  const admin = p.user.role === "admin";

  // Agent queries: everyone's for admins, otherwise those made with your own keys.
  const agentQueries7d = count(db.query(`
    SELECT COUNT(*) AS n FROM audit_log
    WHERE action = 'agent.search' AND at >= ? ${admin ? "" : "AND actor_id = ?"}`).get(...(admin ? [weekAgo] : [weekAgo, p.user.id])));

  const recentDocs = db.query(`
    SELECT d.id, d.title, d.updated_at AS updatedAt, kb.slug AS kbSlug, kb.name AS kbName
    FROM documents d JOIN knowledge_bases kb ON kb.id = d.kb_id
    WHERE ${docAcl.sql} ORDER BY d.updated_at DESC LIMIT 8`).all(...docAcl.params) as Overview["recentDocs"];

  const body: Overview = {
    kbs: count(db.query(`SELECT COUNT(*) AS n FROM knowledge_bases kb WHERE ${acl.sql}`).get(...acl.params)),
    docs: count(db.query(`SELECT COUNT(*) AS n FROM documents d WHERE ${docAcl.sql}`).get(...docAcl.params)),
    activeKeys: count(db.query(`SELECT COUNT(*) AS n FROM api_keys WHERE user_id = ? AND revoked_at IS NULL
                                AND (expires_at IS NULL OR expires_at > ?)`).get(p.user.id, new Date().toISOString())),
    agentQueries7d,
    recentDocs,
    admin: admin
      ? {
          users: count(db.query("SELECT COUNT(*) AS n FROM users WHERE disabled_at IS NULL").get()),
          groups: count(db.query("SELECT COUNT(*) AS n FROM groups").get()),
          recentActivity: queryAudit(db, { limit: 8 }).entries as AuditEntry[],
        }
      : null,
  };
  return c.json(body);
});
