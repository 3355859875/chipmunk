import { Hono } from "hono";
import type { AppEnv } from "../context";
import { badRequest, conflict, forbidden } from "../lib/errors";
import { safeEqual } from "../lib/util";
import { USERNAME_RE, jsonBody, str } from "../lib/validate";
import { countUsers, createUser } from "../store/users";
import { audit } from "../lib/audit";
import { startSession } from "./auth";

export const system = new Hono<AppEnv>();

system.get("/health", (c) => c.json({ name: "chipmunk", version: c.get("deps").config.version }));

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
