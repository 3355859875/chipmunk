import { Hono } from "hono";
import type { AuditEntry } from "@chipmunk/sdk";
import { requireAdmin } from "../auth";
import type { AppEnv, Ctx } from "../context";
import { badRequest } from "../lib/errors";
import { type AuditQuery, queryAudit } from "../lib/audit";

/** The audit log: admins only, read-only. */
export const auditRoutes = new Hono<AppEnv>();

const ISO_RE = /^\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?$/;

function filters(c: Ctx, limit: number): AuditQuery {
  const q = (k: string) => c.req.query(k) || undefined;
  for (const k of ["from", "to"]) {
    const v = q(k);
    if (v && !ISO_RE.test(v)) throw badRequest("invalid_field", `${k} must be a date like 2026-11-28 or an ISO time`);
  }
  const before = q("before") ? Number(q("before")) : undefined;
  if (before !== undefined && !Number.isInteger(before)) throw badRequest("invalid_field", "before must be an entry id");
  return { actor: q("actor"), action: q("action"), kbId: q("kb"), from: q("from"), to: q("to"), before, limit };
}

auditRoutes.get("/audit", (c) => {
  requireAdmin(c);
  const limit = Math.min(200, Math.max(1, Number(c.req.query("limit")) || 50));
  return c.json(queryAudit(c.get("deps").db, filters(c, limit)));
});

const CSV_COLUMNS = ["id", "at", "actor", "via", "keyId", "action", "kb", "target", "detail", "ip"] as const;

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? "" : typeof v === "string" ? v : JSON.stringify(v);
  // Quote everything; neutralise spreadsheet formulas (CSV injection).
  const safe = /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

const csvRow = (e: AuditEntry) => [
  e.id, e.at, e.actor?.name ?? "", e.via, e.keyId, e.action, e.kb?.name ?? e.kb?.id ?? "", e.target, e.detail, e.ip,
].map(csvCell).join(",");

/** The same filters as /audit, as CSV, at most 100 000 rows. */
auditRoutes.get("/audit/export.csv", (c) => {
  requireAdmin(c);
  const { entries } = queryAudit(c.get("deps").db, filters(c, 100_000));
  const body = "﻿" + [CSV_COLUMNS.join(","), ...entries.map(csvRow)].join("\r\n") + "\r\n";
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  return new Response(body, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="chipmunk-audit-${stamp}.csv"`,
    },
  });
});
