import { Hono } from "hono";
import { deleteCookie, setCookie } from "hono/cookie";
import { requireSession, requireUser } from "../auth";
import type { AppEnv, Ctx } from "../context";
import { audit, clientIp } from "../lib/audit";
import { ApiError, unauthorized } from "../lib/errors";
import { jsonBody, str } from "../lib/validate";
import { SESSION_COOKIE, SESSION_TTL_S, createSession, deleteSession, deleteUserSessions } from "../store/sessions";
import { setPassword, toUser, verifyLogin } from "../store/users";

export const auth = new Hono<AppEnv>();

const isHttps = (c: Ctx) =>
  new URL(c.req.url).protocol === "https:" || c.req.header("x-forwarded-proto") === "https";

export function startSession(c: Ctx, userId: string) {
  const token = createSession(c.get("deps").db, userId, c.req.header("user-agent") ?? null);
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true, sameSite: "Lax", path: "/", maxAge: SESSION_TTL_S, secure: isHttps(c),
  });
}

auth.post("/auth/login", async (c) => {
  const { db, loginLimiter } = c.get("deps");
  const body = await jsonBody(c.req.raw);
  const username = str(body, "username", { max: 64 });
  const password = str(body, "password", { max: 256 });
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
  return c.json({ user: toUser(user) });
});

auth.post("/auth/logout", (c) => {
  const p = c.get("principal");
  if (p) audit(c, "auth.logout");
  if (p?.sessionHash) deleteSession(c.get("deps").db, p.sessionHash);
  deleteCookie(c, SESSION_COOKIE, { path: "/" });
  return c.json({ ok: true });
});

auth.get("/me", (c) => {
  const p = requireUser(c);
  return c.json({ user: toUser(p.user), via: p.via, scope: p.scope });
});

auth.post("/me/password", async (c) => {
  const p = requireSession(c);
  const { db } = c.get("deps");
  const body = await jsonBody(c.req.raw);
  const current = str(body, "current", { max: 256 });
  const next = str(body, "next", { min: 8, max: 256 });
  if (!(await verifyLogin(db, p.user.username, current))) throw unauthorized("Current password is wrong");
  await setPassword(db, p.user.id, next);
  // Sign out everywhere else; keep this browser.
  deleteUserSessions(db, p.user.id);
  startSession(c, p.user.id);
  audit(c, "auth.password_changed");
  return c.json({ ok: true });
});
