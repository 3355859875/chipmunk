import { createRoute } from "@hono/zod-openapi";
import type { AuditEntry } from "@chipmunk/sdk";
import { requireAdmin } from "../auth";
import { type AuditQuery, queryAudit } from "../lib/audit";
import { SECURITY, errors, jsonResponse, newRouter, z } from "../openapi";
import { AuditEntry as AuditEntrySchema } from "../schemas";

/** The audit log: admins only, read-only. */
export const auditRoutes = newRouter();

const ISO_RE = /^\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?$/;
const day = (d: string) => z.string().regex(ISO_RE).optional().openapi({ description: d, example: "2026-11-28" });

const Filters = z.object({
  actor: z.string().optional().openapi({ description: "User id" }),
  action: z.string().optional().openapi({ description: "An action, or a prefix ending in \".\" such as \"agent.\"" }),
  kb: z.string().optional().openapi({ description: "Knowledge base id" }),
  from: day("From this date or time (inclusive)"),
  to: day("Up to this date or time"),
  before: z.string().regex(/^\d+$/).optional().openapi({ description: "Entries older than this id; pass `next` back to page" }),
  limit: z.string().optional().openapi({ description: "1–200, default 50" }),
});

function filters(q: z.infer<typeof Filters>, limit: number): AuditQuery {
  return {
    actor: q.actor || undefined, action: q.action || undefined, kbId: q.kb || undefined,
    from: q.from || undefined, to: q.to || undefined, before: q.before ? Number(q.before) : undefined, limit,
  };
}

auditRoutes.openapi(createRoute({
  method: "get", path: "/audit", tags: ["Audit"], security: SECURITY.session,
  summary: "Search the audit log (admins)",
  description: "Newest first. Every sign-in, permission change, key issued or revoked, document change, and agent search and read.",
  request: { query: Filters },
  responses: {
    200: jsonResponse(z.object({ entries: z.array(AuditEntrySchema), next: z.number().int().nullable().openapi({ description: "Pass as before for the next page" }) })),
    ...errors(400, 401, 403),
  },
}), (c) => {
  requireAdmin(c);
  const q = c.req.valid("query");
  const limit = Math.min(200, Math.max(1, Number(q.limit) || 50));
  return c.json(queryAudit(c.get("deps").db, filters(q, limit)), 200);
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
auditRoutes.openapi(createRoute({
  method: "get", path: "/audit/export.csv", tags: ["Audit"], security: SECURITY.session,
  summary: "Export the audit log as CSV (admins)",
  description: "The same filters as /audit; UTF-8 with a BOM so Excel opens it; at most 100 000 rows.",
  request: { query: Filters.omit({ before: true, limit: true }) },
  responses: { 200: { description: "CSV file", content: { "text/csv": { schema: z.string() } } }, ...errors(400, 401, 403) },
}), (c) => {
  requireAdmin(c);
  const { entries } = queryAudit(c.get("deps").db, filters(c.req.valid("query"), 100_000));
  const body = "﻿" + [CSV_COLUMNS.join(","), ...entries.map(csvRow)].join("\r\n") + "\r\n";
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  return new Response(body, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="chipmunk-audit-${stamp}.csv"`,
    },
  });
});
