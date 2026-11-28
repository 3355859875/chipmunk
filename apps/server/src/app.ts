import { existsSync, statSync } from "node:fs";
import { join, normalize, resolve } from "node:path";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { secureHeaders } from "hono/secure-headers";
import { identify, sameOrigin } from "./auth";
import type { Config } from "./config";
import type { AppEnv, Deps } from "./context";
import type { DB } from "./db";
import { ApiError } from "./lib/errors";
import { Logger } from "./lib/log";
import { RateLimiter } from "./lib/ratelimit";
import { describeApi, newRouter } from "./openapi";
import { randomString, USER_CODE_ALPHABET } from "./lib/util";
import { auditRoutes } from "./routes/audit";
import { auth } from "./routes/auth";
import { cli } from "./routes/cli";
import { docs } from "./routes/docs";
import { embeddings } from "./routes/embeddings";
import { groups } from "./routes/groups";
import { imports } from "./routes/imports";
import { overview } from "./routes/overview";
import { kbs } from "./routes/kbs";
import { keys } from "./routes/keys";
import { system } from "./routes/system";
import { users } from "./routes/users";
import { countUsers } from "./store/users";

export interface CreateAppOptions {
  db: DB;
  config: Config;
  /** Fixed setup code, for tests; otherwise a random one is made when there are no users. */
  setupToken?: string;
}

export function createApp(opts: CreateAppOptions) {
  const deps: Deps = {
    db: opts.db,
    config: opts.config,
    setup: { token: countUsers(opts.db) === 0 ? (opts.setupToken ?? randomString(8, USER_CODE_ALPHABET)) : null },
    loginLimiter: new RateLimiter(10, 15 * 60_000),
    log: new Logger(opts.config.logFormat),
    startedAt: new Date(),
    wemmBusy: false,
  };

  const app = new Hono<AppEnv>();

  const pageHeaders = secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:", "blob:"],
      connectSrc: ["'self'"],
      frameAncestors: ["'none'"],
    },
    referrerPolicy: "no-referrer",
  });
  // Stored files are whatever people uploaded: opened directly, they must never run as a page of this site.
  const fileHeaders = secureHeaders({
    contentSecurityPolicy: { defaultSrc: ["'none'"], imgSrc: ["'self'"], styleSrc: ["'unsafe-inline'"], sandbox: [] },
    crossOriginResourcePolicy: "same-origin",
    referrerPolicy: "no-referrer",
  });
  app.use("*", (c, next) => (/^\/api\/docs\/[^/]+\/file$/.test(c.req.path) ? fileHeaders(c, next) : pageHeaders(c, next)));

  app.use("*", async (c, next) => {
    c.set("deps", deps);
    // Keep a caller's request id if it looks like one, so logs line up across a proxy.
    const incoming = c.req.header("x-request-id");
    c.set("requestId", incoming && /^[\w.-]{1,64}$/.test(incoming) ? incoming : randomString(12));
    c.header("x-request-id", c.get("requestId"));
    await next();
  });

  // One log line per API call.
  app.use("/api/*", async (c, next) => {
    const started = performance.now();
    await next();
    const p = c.get("principal");
    deps.log.info("request", {
      id: c.get("requestId"), method: c.req.method, path: new URL(c.req.url).pathname, status: c.res.status,
      ms: Math.round(performance.now() - started), user: p?.user.username, via: p?.via,
    });
  });

  app.onError((err, c) => {
    if (err instanceof ApiError) return c.json({ error: err.code, message: err.message }, err.status);
    // Hono's own body parsing: malformed JSON (400) or a body type the route does not take (415).
    if (err instanceof HTTPException && (err.status === 400 || err.status === 415)) {
      const e = new ApiError(err.status, "invalid_body", err.status === 415 ? "Unsupported content-type for this endpoint" : "Expected a JSON object");
      return c.json({ error: e.code, message: e.message }, e.status);
    }
    deps.log.error("unhandled error", { id: c.get("requestId"), error: err instanceof Error ? err.stack ?? err.message : String(err) });
    return c.json({ error: "internal", message: `Something went wrong on the server (request ${c.get("requestId")})` }, 500);
  });

  const api = newRouter();
  api.use("*", identify, sameOrigin);
  for (const r of [system, auth, keys, cli, users, groups, kbs, imports, docs, embeddings, auditRoutes, overview]) api.route("/", r);
  describeApi(api, opts.config.version);
  api.all("*", (c) => c.json({ error: "not_found", message: "No such endpoint" }, 404));
  app.route("/api", api);

  const dist = opts.config.webDist;
  if (dist && existsSync(join(dist, "index.html"))) {
    const root = resolve(dist);
    app.get("*", async (c) => {
      const path = normalize(decodeURIComponent(new URL(c.req.url).pathname));
      const file = resolve(root, "." + path);
      if (file.startsWith(root + "/") && statSync(file, { throwIfNoEntry: false })?.isFile()) {
        const immutable = path.startsWith("/assets/");
        return new Response(Bun.file(file), { headers: { "cache-control": immutable ? "public, max-age=31536000, immutable" : "no-cache" } });
      }
      // Client-side routes all load the app shell.
      return new Response(Bun.file(join(root, "index.html")), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" } });
    });
  }

  return { app, deps };
}
