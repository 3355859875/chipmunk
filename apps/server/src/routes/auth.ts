import { createRoute } from "@hono/zod-openapi";
import { deleteCookie, setCookie } from "hono/cookie";
import { requireSession, requireUser } from "../auth";
import type { Ctx } from "../context";
import { audit, clientIp } from "../lib/audit";
import { ApiError, unauthorized } from "../lib/errors";
import { SECURITY, errors, jsonBody, jsonResponse, newRouter, z } from "../openapi";
import { KeyScope, Ok, User } from "../schemas";
import { SESSION_COOKIE, SESSION_TTL_S, createSession, deleteSession, deleteUserSessions } from "../store/sessions";
import { setPassword, toUser, verifyLogin } from "../store/users";

export const auth = newRouter();

const isHttps = (c: Ctx) =>
  new URL(c.req.url).protocol === "https:" || c.req.header("x-forwarded-proto") === "https";

export function startSession(c: Ctx, userId: string) {
  const token = createSession(c.get("deps").db, userId, c.req.header("user-agent") ?? null);
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true, sameSite: "Lax", path: "/", maxAge: SESSION_TTL_S, secure: isHttps(c),
  });
}

auth.openapi(createRoute({
  method: "post", path: "/auth/login", tags: ["Accounts"], security: SECURITY.none,
  summary: "Sign in on the web",
  description: "Sets the session cookie. Failed attempts per IP and username are limited.",
  request: { body: jsonBody(z.object({ username: z.string().min(1).max(64), password: z.string().min(1).max(256) })) },
  responses: { 200: jsonResponse(z.object({ user: User })), ...errors(400, 401, 429) },
}), async (c) => {
  const { db, loginLimiter } = c.get("deps");
  const { username, password } = c.req.valid("json");
  const key = `${clientIp(c)}|${username.toLowerCase()}`;
  if (!loginLimiter.allowed(key)) {
    audit(c, "auth.login_blocked", { actor: { id: null, name: username } });
    throw new ApiError(429, "too_many_attempts", "Too many failed sign-ins; wait a few minutes");
  }
  const user = await verifyLogin(db, username, password);
  if (!user || user.disabled_at) {
    loginLimiter.fail(key);
    audit(c, "auth.login_failed", { actor: { id: null, name: username } });
    throw unauthorized("Wrong username or password");
  }
  loginLimiter.reset(key);
  startSession(c, user.id);
  audit(c, "auth.login", { actor: { id: user.id, name: user.username } });
  return c.json({ user: toUser(user) }, 200);
});

auth.openapi(createRoute({
  method: "post", path: "/auth/logout", tags: ["Accounts"], security: SECURITY.session,
  summary: "Sign out of this browser",
  responses: { 200: jsonResponse(Ok) },
}), (c) => {
  const p = c.get("principal");
  if (p) audit(c, "auth.logout");
  if (p?.sessionHash) deleteSession(c.get("deps").db, p.sessionHash);
  deleteCookie(c, SESSION_COOKIE, { path: "/" });
  return c.json({ ok: true as const }, 200);
});

auth.openapi(createRoute({
  method: "get", path: "/me", tags: ["Accounts"], security: SECURITY.any,
  summary: "Who is calling",
  responses: {
    200: jsonResponse(z.object({
      user: User,
      via: z.enum(["session", "key"]),
      scope: KeyScope.nullable().openapi({ description: "The key's scope; null for a browser session" }),
    })),
    ...errors(401),
  },
}), (c) => {
  const p = requireUser(c);
  return c.json({ user: toUser(p.user), via: p.via, scope: p.scope }, 200);
});

auth.openapi(createRoute({
  method: "post", path: "/me/password", tags: ["Accounts"], security: SECURITY.session,
  summary: "Change your password",
  description: "Signs you out everywhere else and keeps this browser signed in.",
  request: { body: jsonBody(z.object({ current: z.string().min(1).max(256), next: z.string().min(8).max(256) })) },
  responses: { 200: jsonResponse(Ok), ...errors(400, 401, 403) },
}), async (c) => {
  const p = requireSession(c);
  const { db } = c.get("deps");
  const { current, next } = c.req.valid("json");
  if (!(await verifyLogin(db, p.user.username, current))) throw unauthorized("Current password is wrong");
  await setPassword(db, p.user.id, next);
  // Sign out everywhere else; keep this browser.
  deleteUserSessions(db, p.user.id);
  startSession(c, p.user.id);
  audit(c, "auth.password_changed");
  return c.json({ ok: true as const }, 200);
});
