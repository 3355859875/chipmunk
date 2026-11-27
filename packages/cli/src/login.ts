import { createHash, randomBytes } from "node:crypto";
import { hostname } from "node:os";
import type { DeviceStart, IssuedKey, KeyScope } from "@chipmunk/sdk";
import { ChipmunkClient, ChipmunkError } from "@chipmunk/sdk";

export interface LoginOptions {
  server: string;
  scope: KeyScope;
  /** Limit the key to these knowledge bases (ids or slugs); all readable ones when absent. */
  kbs?: string[];
  /** Key lifetime in days; never expires when absent. */
  ttlDays?: number;
  name?: string;
  /** Opens a URL in a browser; returns false when it could not. */
  open: (url: string) => Promise<boolean>;
  log: (line: string) => void;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export const defaultKeyName = () => `${hostname()} (cli)`;

const b64url = (b: Buffer) => b.toString("base64url");

/** RFC 7636 verifier and its S256 challenge. */
export function pkcePair() {
  const verifier = b64url(randomBytes(48));
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

const DONE_PAGE = (ok: boolean, msg: string) => `<!doctype html><meta charset="utf-8"><title>Chipmunk</title>
<body style="font:15px -apple-system,system-ui,sans-serif;display:grid;place-items:center;height:90vh;color:#1c1c21;background:#f5f4f1">
<div style="text-align:center"><div style="font-size:40px">${ok ? "🐿" : "⚠️"}</div><p>${msg}</p></div></body>`;

/**
 * Browser login: listen on 127.0.0.1, send the user to the server's
 * authorize page, take the code from the redirect, trade it with the PKCE
 * verifier for a key.
 */
export async function loginWithBrowser(o: LoginOptions): Promise<IssuedKey> {
  const { verifier, challenge } = pkcePair();
  const state = b64url(randomBytes(24));
  const name = o.name ?? defaultKeyName();

  let settle!: (r: { code: string } | { error: string }) => void;
  const got = new Promise<{ code: string } | { error: string }>((r) => (settle = r));

  const listener = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      const url = new URL(req.url);
      if (url.pathname !== "/callback") return new Response("Not found", { status: 404 });
      const code = url.searchParams.get("code");
      if (url.searchParams.get("state") !== state || !code) {
        settle({ error: "The browser came back with a wrong state; try again" });
        return new Response(DONE_PAGE(false, "Login failed: state mismatch. Go back to the terminal."), { status: 400, headers: { "content-type": "text/html; charset=utf-8" } });
      }
      settle({ code });
      return new Response(DONE_PAGE(true, "Signed in. You can close this tab and go back to the terminal."), { headers: { "content-type": "text/html; charset=utf-8" } });
    },
  });

  try {
    const q = new URLSearchParams({ port: String(listener.port), state, challenge, name, scope: o.scope });
    if (o.kbs?.length) q.set("kbs", o.kbs.join(","));
    if (o.ttlDays) q.set("ttl", String(o.ttlDays));
    const url = `${o.server}/cli/authorize?${q}`;
    const opened = await o.open(url);
    o.log(opened ? "Opened your browser to approve this login. If it did not open, visit:" : "Open this page to approve this login:");
    o.log(`  ${url}`);
    o.log("Waiting for approval…");

    const timeout = new Promise<{ error: string }>((r) => setTimeout(() => r({ error: "Timed out waiting for the browser" }), o.timeoutMs ?? 5 * 60_000));
    const r = await Promise.race([got, timeout]);
    if ("error" in r) throw new Error(r.error);

    const client = new ChipmunkClient({ server: o.server, fetch: o.fetch });
    return await client.request<IssuedKey>("POST", "/api/cli/token", { code: r.code, verifier });
  } finally {
    listener.stop(true);
  }
}

/** Device login, for machines that cannot open a browser or be called back. */
export async function loginWithDevice(o: LoginOptions & { sleep?: (ms: number) => Promise<void> }): Promise<IssuedKey> {
  const client = new ChipmunkClient({ server: o.server, fetch: o.fetch });
  const name = o.name ?? defaultKeyName();
  const d = await client.request<DeviceStart>("POST", "/api/cli/device", { name, scope: o.scope, kbs: o.kbs ?? null, ttlDays: o.ttlDays ?? null });
  o.log(`On any device, open:  ${d.verificationUri}`);
  o.log(`and enter the code:   ${d.userCode}`);
  o.log(`(or open ${d.verificationUriComplete})`);
  o.log("Waiting for approval…");

  const sleep = o.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  let interval = d.interval * 1000;
  const deadline = Date.now() + d.expiresIn * 1000;
  while (Date.now() < deadline) {
    await sleep(interval);
    try {
      return await client.request<IssuedKey>("POST", "/api/cli/device/token", { deviceCode: d.deviceCode });
    } catch (e) {
      if (!(e instanceof ChipmunkError)) throw e;
      if (e.code === "authorization_pending") continue;
      if (e.code === "slow_down") { interval += 2000; continue; }
      if (e.code === "access_denied") throw new Error("The login was denied in the browser");
      if (e.code === "expired_token") break;
      throw e;
    }
  }
  throw new Error("The code expired; run login again");
}
