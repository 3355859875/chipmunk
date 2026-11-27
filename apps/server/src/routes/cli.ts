import { Hono } from "hono";
import type { IssuedKey, KeyScope } from "@chipmunk/sdk";
import { requireSession } from "../auth";
import type { AppEnv, Ctx } from "../context";
import { ApiError, badRequest, notFound } from "../lib/errors";
import { jsonBody, oneOf, str } from "../lib/validate";
import {
  AUTH_CODE_TTL_S, DEVICE_INTERVAL_S, DEVICE_TTL_S, createAuthCode, decideDevice, findPendingDevice, pollDevice,
  redeemAuthCode, startDevice,
} from "../store/cliauth";
import { issueKey } from "../store/keys";
import { getUser } from "../store/users";

/**
 * How the CLI gets an API key (see docs/auth.md):
 *
 *   browser:  CLI listens on 127.0.0.1:<port> → opens /cli/authorize → the
 *             signed-in user approves → we send the browser to
 *             http://127.0.0.1:<port>/callback?code&state → CLI posts the code
 *             and its PKCE verifier to /api/cli/token → key.
 *   device:   CLI posts /api/cli/device → shows a code → the user types it at
 *             /cli/device and approves → CLI's poll of /api/cli/device/token
 *             returns the key.
 */
export const cli = new Hono<AppEnv>();

const CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/;
const STATE_RE = /^[A-Za-z0-9_-]{16,128}$/;

function issueFor(c: Ctx, userId: string, keyName: string, scope: KeyScope): IssuedKey {
  const { db } = c.get("deps");
  const user = getUser(db, userId);
  if (!user || user.disabled_at) throw new ApiError(400, "invalid_grant", "The user is gone or disabled");
  const { key, info } = issueKey(db, user.id, keyName, scope);
  return { key, info, user: { id: user.id, username: user.username, role: user.role } };
}

/** The approve button on /cli/authorize. Only ever redirects to the loopback address. */
cli.post("/cli/authorize", async (c) => {
  const p = requireSession(c);
  const body = await jsonBody(c.req.raw);
  const port = Number(body.port);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw badRequest("invalid_field", "port must be 1024–65535");
  const state = str(body, "state", { re: STATE_RE });
  const challenge = str(body, "challenge", { re: CHALLENGE_RE });
  const name = str(body, "name", { max: 80 });
  const scope = oneOf<KeyScope>(body, "scope", ["read", "write"], "read");
  const code = createAuthCode(c.get("deps").db, p.user.id, challenge, name, scope);
  const redirect = `http://127.0.0.1:${port}/callback?${new URLSearchParams({ code, state })}`;
  return c.json({ redirect, expiresIn: AUTH_CODE_TTL_S });
});

cli.post("/cli/token", async (c) => {
  const body = await jsonBody(c.req.raw);
  const code = str(body, "code", { max: 128 });
  const verifier = str(body, "verifier", { min: 43, max: 128 });
  const r = redeemAuthCode(c.get("deps").db, code, verifier);
  if (!r.ok) throw new ApiError(400, r.error, "The code is wrong, used or expired; run login again");
  return c.json(issueFor(c, r.userId, r.keyName, r.scope), 201);
});

cli.post("/cli/device", async (c) => {
  const body = await jsonBody(c.req.raw);
  const name = str(body, "name", { max: 80 });
  const scope = oneOf<KeyScope>(body, "scope", ["read", "write"], "read");
  const { deviceCode, userCode } = startDevice(c.get("deps").db, name, scope);
  const base = c.get("deps").config.publicUrl ?? new URL(c.req.url).origin;
  return c.json({
    deviceCode,
    userCode,
    verificationUri: `${base}/cli/device`,
    verificationUriComplete: `${base}/cli/device?code=${userCode}`,
    expiresIn: DEVICE_TTL_S,
    interval: DEVICE_INTERVAL_S,
  });
});

// Registered before /cli/device/:userCode so "token" is not taken for a code.
cli.post("/cli/device/token", async (c) => {
  const body = await jsonBody(c.req.raw);
  const r = pollDevice(c.get("deps").db, str(body, "deviceCode", { max: 128 }));
  if (!r.ok) return c.json({ error: r.error }, 400);
  return c.json(issueFor(c, r.userId, r.keyName, r.scope), 201);
});

cli.get("/cli/device/:userCode", (c) => {
  requireSession(c);
  const d = findPendingDevice(c.get("deps").db, c.req.param("userCode"));
  if (!d) throw notFound("No waiting login with this code; it may have expired");
  return c.json(d);
});

cli.post("/cli/device/:userCode", async (c) => {
  const p = requireSession(c);
  const body = await jsonBody(c.req.raw);
  if (typeof body.approve !== "boolean") throw badRequest("invalid_field", "approve must be true or false");
  if (!decideDevice(c.get("deps").db, c.req.param("userCode"), p.user.id, body.approve)) {
    throw notFound("No waiting login with this code; it may have expired");
  }
  return c.json({ ok: true });
});
