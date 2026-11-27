import { createRoute } from "@hono/zod-openapi";
import type { ApiKeyInfo } from "@chipmunk/sdk";
import { requireSession, requireUser, viewerOf } from "../auth";
import type { DB } from "../db";
import { audit } from "../lib/audit";
import { badRequest, notFound } from "../lib/errors";
import { SECURITY, errors, jsonBody, jsonResponse, newRouter, pathParam, z } from "../openapi";
import { ApiKeyInfo as ApiKeyInfoSchema, IssuedKey, KeyScope, Ok } from "../schemas";
import { getKbFor, type Viewer } from "../store/kbs";
import { MAX_KEY_TTL_DAYS, issueKey, listKeys, revokeKey, type GrantRequest, type KeyGrant } from "../store/keys";

export const keys = newRouter();

/** What a new key may do; shared by the web and both CLI logins. */
export const GrantFields = z.object({
  scope: KeyScope.default("read"),
  kbs: z.array(z.string().min(1).max(64)).min(1).max(50).nullish()
    .openapi({ description: "Limit the key to these knowledge bases (ids or slugs); left out = everything you can read" }),
  ttlDays: z.number().int().min(1).max(MAX_KEY_TTL_DAYS).nullish()
    .openapi({ description: `Days until the key expires (1–${MAX_KEY_TTL_DAYS}); left out = never` }),
});

export function parseGrant(body: z.infer<typeof GrantFields>): GrantRequest {
  return { scope: body.scope, kbRefs: body.kbs ? [...new Set(body.kbs)] : null, ttlDays: body.ttlDays ?? null };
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

keys.openapi(createRoute({
  method: "get", path: "/keys", tags: ["API keys"], security: SECURITY.session,
  summary: "Your API keys",
  description: "Without the secrets, which are shown only once.",
  responses: { 200: jsonResponse(z.object({ keys: z.array(ApiKeyInfoSchema) })), ...errors(401, 403) },
}), (c) => {
  const p = requireSession(c);
  return c.json({ keys: listKeys(c.get("deps").db, p.user.id) }, 200);
});

keys.openapi(createRoute({
  method: "post", path: "/keys", tags: ["API keys"], security: SECURITY.session,
  summary: "Create an API key",
  description: "The key in the answer is shown this once. It can never do more than its owner.",
  request: { body: jsonBody(GrantFields.extend({ name: z.string().min(1).max(80) })) },
  responses: { 201: jsonResponse(IssuedKey, "Created"), ...errors(400, 401, 403) },
}), (c) => {
  const p = requireSession(c);
  const { db } = c.get("deps");
  const body = c.req.valid("json");
  const grant = resolveGrant(db, viewerOf(p), parseGrant(body));
  const issued = issueKey(db, p.user.id, body.name, grant);
  audit(c, "key.issued", { target: issued.info.id, detail: keyDetail(issued.info, "web") });
  return c.json({ ...issued, user: { id: p.user.id, username: p.user.username, role: p.user.role } }, 201);
});

keys.openapi(createRoute({
  method: "delete", path: "/keys/{id}", tags: ["API keys"], security: SECURITY.session,
  summary: "Revoke one of your keys",
  request: { params: z.object({ id: pathParam("Key id") }) },
  responses: { 200: jsonResponse(Ok), ...errors(401, 403, 404) },
}), (c) => {
  const p = requireSession(c);
  const { id } = c.req.valid("param");
  if (!revokeKey(c.get("deps").db, p.user.id, id)) throw notFound("No such live key");
  audit(c, "key.revoked", { target: id });
  return c.json({ ok: true as const }, 200);
});

/** `chipmunk logout`: a key revokes itself. */
keys.openapi(createRoute({
  method: "post", path: "/keys/self/revoke", tags: ["API keys"], security: [{ apiKey: [] }],
  summary: "Revoke the key making this call",
  description: "What `chipmunk logout` does.",
  responses: { 200: jsonResponse(Ok), ...errors(400, 401) },
}), (c) => {
  const p = requireUser(c);
  if (p.via !== "key" || !p.keyId) throw badRequest("not_a_key", "Call this with the API key to revoke");
  revokeKey(c.get("deps").db, p.user.id, p.keyId);
  audit(c, "key.revoked", { target: p.keyId, detail: { by: "cli logout" } });
  return c.json({ ok: true as const }, 200);
});
