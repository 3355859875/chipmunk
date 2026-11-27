import { createRoute } from "@hono/zod-openapi";
import { requireAdmin } from "../auth";
import { audit } from "../lib/audit";
import { conflict, notFound } from "../lib/errors";
import { nowIso } from "../lib/util";
import { SECURITY, errors, jsonBody, jsonResponse, newRouter, optText, pathParam, USERNAME_RE, z } from "../openapi";
import { Role, User } from "../schemas";
import { deleteUserSessions } from "../store/sessions";
import { countActiveAdmins, createUser, findUserByName, getUser, listUsers, setPassword, toUser } from "../store/users";

/** Admin-only account management. */
export const users = newRouter();

const TAG = ["Accounts"];

users.openapi(createRoute({
  method: "get", path: "/users", tags: TAG, security: SECURITY.session,
  summary: "All accounts (admins)",
  responses: { 200: jsonResponse(z.object({ users: z.array(User) })), ...errors(401, 403) },
}), (c) => {
  requireAdmin(c);
  return c.json({ users: listUsers(c.get("deps").db).map(toUser) }, 200);
});

users.openapi(createRoute({
  method: "post", path: "/users", tags: TAG, security: SECURITY.session,
  summary: "Create an account (admins)",
  description: "There is no self sign-up; admins create every account.",
  request: {
    body: jsonBody(z.object({
      username: z.string().regex(USERNAME_RE).openapi({ description: "2–32 letters, digits, . _ -", example: "amy" }),
      password: z.string().min(8).max(256),
      displayName: optText(64),
      role: Role.default("member"),
    })),
  },
  responses: { 201: jsonResponse(z.object({ user: User }), "Created"), ...errors(400, 401, 403, 409) },
}), async (c) => {
  requireAdmin(c);
  const { db } = c.get("deps");
  const { username, password, displayName, role } = c.req.valid("json");
  if (findUserByName(db, username)) throw conflict("username_taken", "That username is taken");
  const user = await createUser(db, { username, password, displayName: displayName ?? "", role });
  audit(c, "user.created", { target: user.id, detail: { username, role } });
  return c.json({ user: toUser(user) }, 201);
});

users.openapi(createRoute({
  method: "patch", path: "/users/{id}", tags: TAG, security: SECURITY.session,
  summary: "Change an account (admins)",
  description: "Disabling an account or resetting its password signs it out everywhere. There must always be one active admin.",
  request: {
    params: z.object({ id: pathParam("User id") }),
    body: jsonBody(z.object({
      displayName: z.string().min(1).max(64).optional(),
      role: Role.optional(),
      disabled: z.boolean().optional(),
      password: z.string().min(8).max(256).optional(),
    })),
  },
  responses: { 200: jsonResponse(z.object({ user: User })), ...errors(400, 401, 403, 404, 409) },
}), async (c) => {
  const me = requireAdmin(c);
  const { db } = c.get("deps");
  const target = getUser(db, c.req.valid("param").id);
  if (!target) throw notFound("No such user");
  const body = c.req.valid("json");

  const role = body.role ?? target.role;
  const disabled = body.disabled ?? target.disabled_at !== null;
  const losesAdmin = target.role === "admin" && !target.disabled_at && (role !== "admin" || disabled);
  if (losesAdmin && countActiveAdmins(db) <= 1) throw conflict("last_admin", "There must be at least one active admin");
  if (target.id === me.user.id && disabled) throw conflict("self_disable", "You cannot disable yourself");

  if (body.displayName !== undefined) db.query("UPDATE users SET display_name = ? WHERE id = ?").run(body.displayName, target.id);
  db.query("UPDATE users SET role = ?, disabled_at = ? WHERE id = ?")
    .run(role, disabled ? (target.disabled_at ?? nowIso()) : null, target.id);
  if (disabled) deleteUserSessions(db, target.id);
  if (body.password !== undefined) {
    await setPassword(db, target.id, body.password);
    deleteUserSessions(db, target.id);
  }
  const changed: Record<string, unknown> = { username: target.username };
  if (role !== target.role) changed.role = role;
  if (disabled !== (target.disabled_at !== null)) changed.disabled = disabled;
  if (body.displayName !== undefined) changed.displayName = body.displayName;
  if (body.password !== undefined) changed.passwordReset = true;
  audit(c, "user.updated", { target: target.id, detail: changed });
  return c.json({ user: toUser(getUser(db, target.id)!) }, 200);
});
