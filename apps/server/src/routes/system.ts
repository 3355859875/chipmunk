import { Hono } from "hono";
import type { AppEnv } from "../context";
import { badRequest, conflict, forbidden } from "../lib/errors";
import { safeEqual } from "../lib/util";
import { USERNAME_RE, jsonBody, str } from "../lib/validate";
import { countUsers, createUser } from "../store/users";
import { audit } from "../lib/audit";
import { startSession } from "./auth";

export const system = new Hono<AppEnv>();

/** Liveness and readiness in one: 200 when the database answers, 503 when it does not. */
system.get("/health", (c) => {
  const { db, config, startedAt } = c.get("deps");
  let database: "ok" | "error" = "ok";
  try {
    db.query("SELECT 1").get();
  } catch {
    database = "error";
  }
  const { user_version: schema } = (database === "ok" ? db.query("PRAGMA user_version").get() : { user_version: -1 }) as { user_version: number };
  return c.json({
    name: "chipmunk" as const,
    version: config.version,
    status: database === "ok" ? "ok" : "degraded",
    database,
    schema,
    startedAt: startedAt.toISOString(),
    uptimeS: Math.round((Date.now() - startedAt.getTime()) / 1000),
  }, database === "ok" ? 200 : 503);
});

system.get("/setup", (c) => c.json({ needsSetup: countUsers(c.get("deps").db) === 0 }));

/** First run: whoever has the setup code from the server log creates the first admin. */
system.post("/setup", async (c) => {
  const { db, setup } = c.get("deps");
  if (countUsers(db) > 0 || !setup.token) throw conflict("already_set_up", "This server already has an admin");
  const body = await jsonBody(c.req.raw);
  const token = str(body, "token").trim().toUpperCase();
  if (!safeEqual(token, setup.token)) throw forbidden("Wrong setup code; it is printed in the server log");
  const username = str(body, "username", { re: USERNAME_RE });
  const password = str(body, "password", { min: 8, max: 256 });
  const displayName = str(body, "displayName", { optional: true, max: 64 });
  if (countUsers(db) > 0) throw badRequest("already_set_up");
  const user = await createUser(db, { username, password, displayName, role: "admin" });
  setup.token = null;
  startSession(c, user.id);
  audit(c, "auth.setup", { actor: { id: user.id, name: user.username }, target: user.id });
  return c.json({ ok: true }, 201);
});
