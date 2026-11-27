import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../src/app";
import { loadConfig } from "../src/config";
import { openDb } from "../src/db";

export const SETUP = "BCDFGHJK";
export const ORIGIN = "http://chipmunk.test";

export function makeServer(overrides: Partial<ReturnType<typeof loadConfig>> = {}) {
  const db = openDb(":memory:");
  // Stored files go to a fresh temporary directory per server.
  const dataDir = mkdtempSync(join(tmpdir(), "chipmunk-test-"));
  const config = { ...loadConfig({}), dataDir, webDist: null, logFormat: "off" as const, ...overrides };
  const { app, deps } = createApp({ db, config, setupToken: SETUP });
  return { app, db, deps };
}

type App = ReturnType<typeof makeServer>["app"];

/** A browser-like client: keeps the session cookie, sends Origin like a same-site page. */
export class Browser {
  cookie = "";
  constructor(private app: App) {}

  async call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const h: Record<string, string> = { host: "chipmunk.test", origin: ORIGIN, ...headers };
    if (this.cookie) h.cookie = this.cookie;
    let payload: BodyInit | undefined;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) {
      h["content-type"] = "application/json";
      payload = JSON.stringify(body);
    }
    const res = await this.app.request(ORIGIN + path, { method, headers: h, body: payload });
    const set = res.headers.get("set-cookie");
    if (set) {
      const m = set.match(/chipmunk_session=([^;]*)/);
      if (m) this.cookie = m[1] ? `chipmunk_session=${m[1]}` : "";
    }
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }
}

/** A key-holding client like the CLI: no cookies, no Origin. */
export function keyClient(app: App, key: string) {
  return async (method: string, path: string, body?: unknown) => {
    const headers: Record<string, string> = { authorization: `Bearer ${key}`, host: "chipmunk.test" };
    if (body !== undefined) headers["content-type"] = "application/json";
    const res = await app.request(ORIGIN + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
}

/** A fresh server with admin "root" signed in. */
export async function withAdmin(overrides: Parameters<typeof makeServer>[0] = {}) {
  const s = makeServer(overrides);
  const admin = new Browser(s.app);
  const r = await admin.call("POST", "/api/setup", { token: SETUP, username: "root", password: "correct horse" });
  if (r.status !== 201) throw new Error(`setup failed: ${JSON.stringify(r.body)}`);
  return { ...s, admin };
}

/** A client with no credentials at all, like the CLI before it has a key. */
export function anonClient(app: App) {
  return async (method: string, path: string, body?: unknown) => {
    const headers: Record<string, string> = { host: "chipmunk.test" };
    if (body !== undefined) headers["content-type"] = "application/json";
    const res = await app.request(ORIGIN + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
}
