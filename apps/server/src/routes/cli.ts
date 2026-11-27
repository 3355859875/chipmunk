import { createRoute } from "@hono/zod-openapi";
import type { IssuedKey } from "@chipmunk/sdk";
import { requireSession, viewerOf } from "../auth";
import type { Ctx } from "../context";
import { ApiError, notFound } from "../lib/errors";
import { SECURITY, errors, jsonBody, jsonResponse, newRouter, z } from "../openapi";
import { ApiErrorBody, DeviceStart, IssuedKey as IssuedKeySchema, KeyScope, Ok } from "../schemas";
import {
  AUTH_CODE_TTL_S, DEVICE_INTERVAL_S, DEVICE_TTL_S, createAuthCode, decideDevice, findPendingDevice, pollDevice,
  redeemAuthCode, startDevice,
} from "../store/cliauth";
import { issueKey, type GrantRequest } from "../store/keys";
import { getUser } from "../store/users";
import { audit } from "../lib/audit";
import { GrantFields, keyDetail, parseGrant, resolveGrant } from "./keys";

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
export const cli = newRouter();

const TAG = ["CLI login"];
const userCodeParam = z.object({ userCode: z.string().min(1).max(16).openapi({ description: "The code shown by the CLI", example: "BCDF-GHJK" }) });

const CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/;
const STATE_RE = /^[A-Za-z0-9_-]{16,128}$/;

function issueFor(c: Ctx, userId: string, keyName: string, req: GrantRequest): IssuedKey {
  const { db } = c.get("deps");
  const user = getUser(db, userId);
  if (!user || user.disabled_at) throw new ApiError(400, "invalid_grant", "The user is gone or disabled");
  // Resolved now, with the user's access at the moment the key is made.
  const grant = resolveGrant(db, { user, limitKeyId: null }, req);
  const { key, info } = issueKey(db, user.id, keyName, grant);
  audit(c, "key.issued", { actor: { id: user.id, name: user.username }, via: "anonymous", target: info.id, detail: keyDetail(info, "cli") });
  return { key, info, user: { id: user.id, username: user.username, role: user.role } };
}

/** The approve button on /cli/authorize. Only ever redirects to the loopback address. */
cli.openapi(createRoute({
  method: "post", path: "/cli/authorize", tags: TAG, security: SECURITY.session,
  summary: "Approve a browser CLI login",
  description: "The approve button on /cli/authorize. Answers with the loopback address to send the browser to.",
  request: {
    body: jsonBody(GrantFields.extend({
      port: z.number().int().min(1024).max(65535).openapi({ description: "Port the CLI listens on at 127.0.0.1" }),
      state: z.string().regex(STATE_RE),
      challenge: z.string().regex(CHALLENGE_RE).openapi({ description: "PKCE S256 code challenge" }),
      name: z.string().min(1).max(80).openapi({ description: "Name for the new key" }),
    })),
  },
  responses: { 200: jsonResponse(z.object({ redirect: z.string(), expiresIn: z.number().int() })), ...errors(400, 401, 403) },
}), (c) => {
  const p = requireSession(c);
  const body = c.req.valid("json");
  const req = parseGrant(body);
  resolveGrant(c.get("deps").db, viewerOf(p), req); // refuse up front, not after the redirect
  const code = createAuthCode(c.get("deps").db, p.user.id, body.challenge, body.name, req);
  const redirect = `http://127.0.0.1:${body.port}/callback?${new URLSearchParams({ code, state: body.state })}`;
  return c.json({ redirect, expiresIn: AUTH_CODE_TTL_S }, 200);
});

cli.openapi(createRoute({
  method: "post", path: "/cli/token", tags: TAG, security: SECURITY.none,
  summary: "Exchange a browser-login code for an API key",
  request: { body: jsonBody(z.object({ code: z.string().min(1).max(128), verifier: z.string().min(43).max(128).openapi({ description: "PKCE code verifier" }) })) },
  responses: { 201: jsonResponse(IssuedKeySchema, "Key issued"), ...errors(400) },
}), (c) => {
  const { code, verifier } = c.req.valid("json");
  const r = redeemAuthCode(c.get("deps").db, code, verifier);
  if (!r.ok) throw new ApiError(400, r.error, "The code is wrong, used or expired; run login again");
  return c.json(issueFor(c, r.userId, r.keyName, r.grant), 201);
});

cli.openapi(createRoute({
  method: "post", path: "/cli/device", tags: TAG, security: SECURITY.none,
  summary: "Start a device-code login",
  description: "For machines without a browser: show userCode, then poll /cli/device/token.",
  request: { body: jsonBody(GrantFields.extend({ name: z.string().min(1).max(80) })) },
  responses: { 200: jsonResponse(DeviceStart), ...errors(400) },
}), (c) => {
  const body = c.req.valid("json");
  const { deviceCode, userCode } = startDevice(c.get("deps").db, body.name, parseGrant(body));
  const base = c.get("deps").config.publicUrl ?? new URL(c.req.url).origin;
  return c.json({
    deviceCode,
    userCode,
    verificationUri: `${base}/cli/device`,
    verificationUriComplete: `${base}/cli/device?code=${userCode}`,
    expiresIn: DEVICE_TTL_S,
    interval: DEVICE_INTERVAL_S,
  }, 200);
});

// Registered before /cli/device/{userCode} so "token" is not taken for a code.
cli.openapi(createRoute({
  method: "post", path: "/cli/device/token", tags: TAG, security: SECURITY.none,
  summary: "Poll a device-code login",
  description: "400 with authorization_pending until someone approves; slow_down when polled faster than interval.",
  request: { body: jsonBody(z.object({ deviceCode: z.string().min(1).max(128) })) },
  responses: { 201: jsonResponse(IssuedKeySchema, "Approved: the key"), 400: jsonResponse(ApiErrorBody, "Not yet, denied or expired") },
}), (c) => {
  const r = pollDevice(c.get("deps").db, c.req.valid("json").deviceCode);
  if (!r.ok) return c.json({ error: r.error }, 400);
  return c.json(issueFor(c, r.userId, r.keyName, r.grant), 201);
});

cli.openapi(createRoute({
  method: "get", path: "/cli/device/{userCode}", tags: TAG, security: SECURITY.session,
  summary: "A waiting device login, for the approval page",
  request: { params: userCodeParam },
  responses: {
    200: jsonResponse(z.object({
      userCode: z.string(), keyName: z.string(), scope: KeyScope, kbs: z.array(z.string()).nullable(), ttlDays: z.number().int().nullable(),
    })),
    ...errors(401, 403, 404),
  },
}), (c) => {
  requireSession(c);
  const d = findPendingDevice(c.get("deps").db, c.req.valid("param").userCode);
  if (!d) throw notFound("No waiting login with this code; it may have expired");
  return c.json(d, 200);
});

cli.openapi(createRoute({
  method: "post", path: "/cli/device/{userCode}", tags: TAG, security: SECURITY.session,
  summary: "Approve or deny a device login",
  request: { params: userCodeParam, body: jsonBody(z.object({ approve: z.boolean() })) },
  responses: { 200: jsonResponse(Ok), ...errors(400, 401, 403, 404) },
}), (c) => {
  const p = requireSession(c);
  const { approve } = c.req.valid("json");
  const { userCode } = c.req.valid("param");
  const pending = findPendingDevice(c.get("deps").db, userCode);
  if (approve && pending) {
    resolveGrant(c.get("deps").db, viewerOf(p), { scope: pending.scope, kbRefs: pending.kbs, ttlDays: pending.ttlDays });
  }
  if (!decideDevice(c.get("deps").db, userCode, p.user.id, approve)) {
    throw notFound("No waiting login with this code; it may have expired");
  }
  return c.json({ ok: true as const }, 200);
});
