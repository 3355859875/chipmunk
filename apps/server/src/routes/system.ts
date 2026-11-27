import { createRoute } from "@hono/zod-openapi";
import { audit } from "../lib/audit";
import { badRequest, conflict, forbidden } from "../lib/errors";
import { safeEqual } from "../lib/util";
import { SECURITY, errors, jsonBody, jsonResponse, newRouter, optText, USERNAME_RE, z } from "../openapi";
import { Health, Ok } from "../schemas";
import { countUsers, createUser } from "../store/users";
import { startSession } from "./auth";

export const system = newRouter();

/** Liveness and readiness in one: 200 when the database answers, 503 when it does not. */
system.openapi(createRoute({
  method: "get", path: "/health", tags: ["System"], security: SECURITY.none,
  summary: "Health, version and database state",
  description: "200 when the database answers, 503 when it does not. The CLI uses it to check a server address.",
  responses: { 200: jsonResponse(Health), 503: jsonResponse(Health, "The database does not answer") },
}), (c) => {
  const { db, config, startedAt } = c.get("deps");
  let database: "ok" | "error" = "ok";
  try {
    db.query("SELECT 1").get();
  } catch {
    database = "error";
  }
  const { user_version: schema } = (database === "ok" ? db.query("PRAGMA user_version").get() : { user_version: -1 }) as { user_version: number };
  const body = {
    name: "chipmunk" as const,
    version: config.version,
    status: database === "ok" ? "ok" as const : "degraded" as const,
    database,
    schema,
    startedAt: startedAt.toISOString(),
    uptimeS: Math.round((Date.now() - startedAt.getTime()) / 1000),
  };
  return database === "ok" ? c.json(body, 200) : c.json(body, 503);
});

system.openapi(createRoute({
  method: "get", path: "/setup", tags: ["System"], security: SECURITY.none,
  summary: "Whether the first admin still has to be created",
  responses: { 200: jsonResponse(z.object({ needsSetup: z.boolean() })) },
}), (c) => c.json({ needsSetup: countUsers(c.get("deps").db) === 0 }, 200));

/** First run: whoever has the setup code from the server log creates the first admin. */
system.openapi(createRoute({
  method: "post", path: "/setup", tags: ["System"], security: SECURITY.none,
  summary: "Create the first admin with the setup code",
  description: "The setup code is printed in the server log on first start. Signs the new admin in.",
  request: {
    body: jsonBody(z.object({
      token: z.string().min(1).openapi({ description: "Setup code from the server log", example: "BCDFGHJK" }),
      username: z.string().regex(USERNAME_RE),
      password: z.string().min(8).max(256),
      displayName: optText(64),
    })),
  },
  responses: { 201: jsonResponse(Ok, "Created and signed in"), ...errors(400, 403, 409) },
}), async (c) => {
  const { db, setup } = c.get("deps");
  if (countUsers(db) > 0 || !setup.token) throw conflict("already_set_up", "This server already has an admin");
  const body = c.req.valid("json");
  if (!safeEqual(body.token.trim().toUpperCase(), setup.token)) throw forbidden("Wrong setup code; it is printed in the server log");
  if (countUsers(db) > 0) throw badRequest("already_set_up");
  const user = await createUser(db, { username: body.username, password: body.password, displayName: body.displayName ?? "", role: "admin" });
  setup.token = null;
  startSession(c, user.id);
  audit(c, "auth.setup", { actor: { id: user.id, name: user.username }, target: user.id });
  return c.json({ ok: true as const }, 201);
});
