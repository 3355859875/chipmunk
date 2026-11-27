import { Hono } from "hono";
import type { KeyScope } from "@chipmunk/sdk";
import { requireSession, requireUser } from "../auth";
import type { AppEnv } from "../context";
import { badRequest, notFound } from "../lib/errors";
import { jsonBody, oneOf, str } from "../lib/validate";
import { issueKey, listKeys, revokeKey } from "../store/keys";

export const keys = new Hono<AppEnv>();

keys.get("/keys", (c) => {
  const p = requireSession(c);
  return c.json({ keys: listKeys(c.get("deps").db, p.user.id) });
});

keys.post("/keys", async (c) => {
  const p = requireSession(c);
  const body = await jsonBody(c.req.raw);
  const name = str(body, "name", { max: 80 });
  const scope = oneOf<KeyScope>(body, "scope", ["read", "write"], "read");
  const issued = issueKey(c.get("deps").db, p.user.id, name, scope);
  return c.json({ ...issued, user: { id: p.user.id, username: p.user.username, role: p.user.role } }, 201);
});

keys.delete("/keys/:id", (c) => {
  const p = requireSession(c);
  if (!revokeKey(c.get("deps").db, p.user.id, c.req.param("id"))) throw notFound("No such live key");
  return c.json({ ok: true });
});

/** `chipmunk logout`: a key revokes itself. */
keys.post("/keys/self/revoke", (c) => {
  const p = requireUser(c);
  if (p.via !== "key" || !p.keyId) throw badRequest("not_a_key", "Call this with the API key to revoke");
  revokeKey(c.get("deps").db, p.user.id, p.keyId);
  return c.json({ ok: true });
});
