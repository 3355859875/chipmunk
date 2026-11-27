import type { MiddlewareHandler } from "hono";
import { getCookie } from "hono/cookie";
import type { AppEnv, Ctx, Principal } from "./context";
import { ApiError, forbidden, unauthorized } from "./lib/errors";
import type { Viewer } from "./store/kbs";
import { lookupKey } from "./store/keys";
import { SESSION_COOKIE, sessionUserId } from "./store/sessions";
import { getUser } from "./store/users";

/** Works out who is calling: an API key in Authorization wins over a session cookie. */
export const identify: MiddlewareHandler<AppEnv> = async (c, next) => {
  const { db } = c.get("deps");
  let principal: Principal | null = null;
  const auth = c.req.header("authorization");
  if (auth) {
    const m = auth.match(/^Bearer\s+(\S+)$/i);
    const key = m ? lookupKey(db, m[1]!) : ({ ok: false, reason: "invalid" } as const);
    // A bad key is an error, never a silent fallback to the cookie.
    if (!key.ok) {
      if (key.reason === "expired") throw new ApiError(401, "key_expired", "This API key has expired; run chipmunk login again");
      throw unauthorized("Invalid or revoked API key");
    }
    const user = getUser(db, key.userId);
    if (!user || user.disabled_at) throw unauthorized("This key's user is disabled");
    principal = { user, via: "key", scope: key.scope, keyId: key.id, kbLimited: key.kbLimited, sessionHash: null };
  } else {
    const token = getCookie(c, SESSION_COOKIE);
    const s = token ? sessionUserId(db, token) : null;
    const user = s ? getUser(db, s.userId) : null;
    if (s && user && !user.disabled_at) principal = { user, via: "session", scope: null, keyId: null, kbLimited: false, sessionHash: s.idHash };
  }
  c.set("principal", principal);
  await next();
};

/**
 * Cookie-authenticated writes must come from our own pages. Browsers send
 * Origin on cross-site POSTs; API-key calls carry no ambient credential,
 * so they need no check.
 */
export const sameOrigin: MiddlewareHandler<AppEnv> = async (c, next) => {
  const unsafe = !["GET", "HEAD", "OPTIONS"].includes(c.req.method);
  if (unsafe && !c.req.header("authorization")) {
    const origin = c.req.header("origin");
    const site = c.req.header("sec-fetch-site");
    const host = c.req.header("host");
    if (origin && origin !== "null") {
      if (new URL(origin).host !== host) throw forbidden("Cross-site request refused");
    } else if (site && site !== "same-origin" && site !== "none") {
      throw forbidden("Cross-site request refused");
    }
  }
  await next();
};

export function requireUser(c: Ctx): Principal {
  const p = c.get("principal");
  if (!p) throw unauthorized();
  return p;
}

/** For pages only: account and admin actions are not open to API keys. */
export function requireSession(c: Ctx): Principal {
  const p = requireUser(c);
  if (p.via !== "session") throw forbidden("Sign in on the web to do this; API keys cannot");
  return p;
}

export function requireAdmin(c: Ctx): Principal {
  const p = requireSession(c);
  if (p.user.role !== "admin") throw forbidden("Only admins can do this");
  return p;
}

/** Writes through a key need a write-scoped key. */
export function requireWriteScope(p: Principal) {
  if (p.via === "key" && p.scope !== "write") throw forbidden("This API key is read-only");
}

/** The access lens for store queries: the user, narrowed by a knowledge-base-limited key. */
export function viewerOf(p: Principal): Viewer {
  return { user: p.user, limitKeyId: p.via === "key" && p.kbLimited ? p.keyId : null };
}

export const viewer = (c: Ctx): Viewer => viewerOf(requireUser(c));
