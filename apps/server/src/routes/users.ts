import { Hono } from "hono";
import type { Role } from "@chipmunk/sdk";
import { requireAdmin } from "../auth";
import type { AppEnv } from "../context";
import { badRequest, conflict, notFound } from "../lib/errors";
import { USERNAME_RE, jsonBody, oneOf, str } from "../lib/validate";
import { deleteUserSessions } from "../store/sessions";
import { countActiveAdmins, createUser, findUserByName, getUser, listUsers, setPassword, toUser } from "../store/users";
import { nowIso } from "../lib/util";
import { audit } from "../lib/audit";

/** Admin-only account management. */
export const users = new Hono<AppEnv>();

users.get("/users", (c) => {
  requireAdmin(c);
  return c.json({ users: listUsers(c.get("deps").db).map(toUser) });
});

users.post("/users", async (c) => {
  requireAdmin(c);
  const { db } = c.get("deps");
  const body = await jsonBody(c.req.raw);
  const username = str(body, "username", { re: USERNAME_RE });
  const password = str(body, "password", { min: 8, max: 256 });
  const displayName = str(body, "displayName", { optional: true, max: 64 });
  const role = oneOf<Role>(body, "role", ["admin", "member"], "member");
  if (findUserByName(db, username)) throw conflict("username_taken", "That username is taken");
  const user = await createUser(db, { username, password, displayName, role });
  audit(c, "user.created", { target: user.id, detail: { username, role } });
  return c.json({ user: toUser(user) }, 201);
});

users.patch("/users/:id", async (c) => {
  const me = requireAdmin(c);
  const { db } = c.get("deps");
  const target = getUser(db, c.req.param("id"));
  if (!target) throw notFound("No such user");
  const body = await jsonBody(c.req.raw);

  const role = body.role === undefined ? target.role : oneOf<Role>(body, "role", ["admin", "member"]);
  const disabled = body.disabled === undefined ? target.disabled_at !== null : body.disabled;
  if (typeof disabled !== "boolean") throw badRequest("invalid_field", "disabled must be true or false");
  const losesAdmin = target.role === "admin" && !target.disabled_at && (role !== "admin" || disabled);
  if (losesAdmin && countActiveAdmins(db) <= 1) throw conflict("last_admin", "There must be at least one active admin");
  if (target.id === me.user.id && disabled) throw conflict("self_disable", "You cannot disable yourself");

  if (body.displayName !== undefined) {
    db.query("UPDATE users SET display_name = ? WHERE id = ?").run(str(body, "displayName", { min: 1, max: 64 }), target.id);
  }
  db.query("UPDATE users SET role = ?, disabled_at = ? WHERE id = ?")
    .run(role, disabled ? (target.disabled_at ?? nowIso()) : null, target.id);
  if (disabled) deleteUserSessions(db, target.id);
  if (body.password !== undefined) {
    await setPassword(db, target.id, str(body, "password", { min: 8, max: 256 }));
    deleteUserSessions(db, target.id);
  }
  const changed: Record<string, unknown> = { username: target.username };
  if (role !== target.role) changed.role = role;
  if (disabled !== (target.disabled_at !== null)) changed.disabled = disabled;
  if (body.displayName !== undefined) changed.displayName = body.displayName;
  if (body.password !== undefined) changed.passwordReset = true;
  audit(c, "user.updated", { target: target.id, detail: changed });
  return c.json({ user: toUser(getUser(db, target.id)!) });
});
