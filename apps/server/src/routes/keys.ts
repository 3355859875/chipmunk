import { Hono } from "hono";
import type { ApiKeyInfo, KeyScope } from "@chipmunk/sdk";
import { requireSession, requireUser, viewerOf } from "../auth";
import type { AppEnv } from "../context";
import type { DB } from "../db";
import { audit } from "../lib/audit";
import { badRequest, notFound } from "../lib/errors";
import { jsonBody, oneOf, str } from "../lib/validate";
import { getKbFor, type Viewer } from "../store/kbs";
import { MAX_KEY_TTL_DAYS, issueKey, listKeys, revokeKey, type GrantRequest, type KeyGrant } from "../store/keys";

export const keys = new Hono<AppEnv>();

export function parseGrant(body: Record<string, unknown>): GrantRequest {
  const scope = oneOf<KeyScope>(body, "scope", ["read", "write"], "read");
  let kbRefs: string[] | null = null;
  if (body.kbs !== undefined && body.kbs !== null) {
    const v = body.kbs;
    if (!Array.isArray(v) || v.length === 0 || v.length > 50 || !v.every((x) => typeof x === "string" && x.length > 0 && x.length <= 64)) {
      throw badRequest("invalid_field", "kbs must be a non-empty list of knowledge base ids or slugs");
    }
    kbRefs = [...new Set(v as string[])];
  }
  let ttlDays: number | null = null;
  if (body.ttlDays !== undefined && body.ttlDays !== null) {
    const n = body.ttlDays;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > MAX_KEY_TTL_DAYS) {
      throw badRequest("invalid_field", `ttlDays must be a whole number of days, 1–${MAX_KEY_TTL_DAYS}`);
    }
    ttlDays = n;
  }
  return { scope, kbRefs, ttlDays };
}

/** Turns refs into ids the user can read; refuses rather than silently dropping one. */
export function resolveGrant(db: DB, viewer: Viewer, req: GrantRequest): KeyGrant {
  if (!req.kbRefs) return { scope: req.scope, kbIds: null, ttlDays: req.ttlDays };
  const kbIds = req.kbRefs.map((ref) => {
    const kb = getKbFor(db, viewer, ref);
    if (!kb) throw badRequest("invalid_kb", `No knowledge base "${ref}" that you can read`);
    return kb.id;
  });
  return { scope: req.scope, kbIds: [...new Set(kbIds)], ttlDays: req.ttlDays };
}

export const keyDetail = (info: ApiKeyInfo, source: "web" | "cli") => ({
  name: info.name, scope: info.scope, kbs: info.kbs?.map((k) => k.slug) ?? null, expiresAt: info.expiresAt, source,
});

keys.get("/keys", (c) => {
  const p = requireSession(c);
  return c.json({ keys: listKeys(c.get("deps").db, p.user.id) });
});

keys.post("/keys", async (c) => {
  const p = requireSession(c);
  const { db } = c.get("deps");
  const body = await jsonBody(c.req.raw);
  const name = str(body, "name", { max: 80 });
  const grant = resolveGrant(db, viewerOf(p), parseGrant(body));
  const issued = issueKey(db, p.user.id, name, grant);
  audit(c, "key.issued", { target: issued.info.id, detail: keyDetail(issued.info, "web") });
  return c.json({ ...issued, user: { id: p.user.id, username: p.user.username, role: p.user.role } }, 201);
});

keys.delete("/keys/:id", (c) => {
  const p = requireSession(c);
  if (!revokeKey(c.get("deps").db, p.user.id, c.req.param("id"))) throw notFound("No such live key");
  audit(c, "key.revoked", { target: c.req.param("id") });
  return c.json({ ok: true });
});

/** `chipmunk logout`: a key revokes itself. */
keys.post("/keys/self/revoke", (c) => {
  const p = requireUser(c);
  if (p.via !== "key" || !p.keyId) throw badRequest("not_a_key", "Call this with the API key to revoke");
  revokeKey(c.get("deps").db, p.user.id, p.keyId);
  audit(c, "key.revoked", { target: p.keyId, detail: { by: "cli logout" } });
  return c.json({ ok: true });
});
