import { describe, expect, test } from "bun:test";
import { pkceS256, randomString } from "../src/lib/util";
import { keyClient, withAdmin } from "./helpers";

describe("browser login (loopback + PKCE)", () => {
  async function authorize() {
    const s = await withAdmin();
    const verifier = randomString(64);
    const state = randomString(24);
    const r = await s.admin.call("POST", "/api/cli/authorize", {
      port: 53682, state, challenge: pkceS256(verifier), name: "test-cli", scope: "write",
    });
    expect(r.status).toBe(200);
    const url = new URL(r.body.redirect);
    return { ...s, verifier, state, url, code: url.searchParams.get("code")! };
  }

  test("redirects only to the loopback callback, and the code yields a key once", async () => {
    const { app, admin, verifier, state, url, code } = await authorize();
    expect(url.origin).toBe("http://127.0.0.1:53682");
    expect(url.pathname).toBe("/callback");
    expect(url.searchParams.get("state")).toBe(state);

    const tok = await admin.call("POST", "/api/cli/token", { code, verifier });
    expect(tok.status).toBe(201);
    expect(tok.body.info).toMatchObject({ name: "test-cli", scope: "write" });
    expect((await keyClient(app, tok.body.key)("GET", "/api/me")).body.user.username).toBe("root");

    expect((await admin.call("POST", "/api/cli/token", { code, verifier })).body.error).toBe("invalid_grant");
  });

  test("a wrong verifier burns the code", async () => {
    const { admin, verifier, code } = await authorize();
    expect((await admin.call("POST", "/api/cli/token", { code, verifier: randomString(64) })).status).toBe(400);
    expect((await admin.call("POST", "/api/cli/token", { code, verifier })).status).toBe(400);
  });

  test("approving needs a signed-in browser", async () => {
    const { app } = await withAdmin();
    const r = await app.request("http://chipmunk.test/api/cli/authorize", {
      method: "POST",
      headers: { "content-type": "application/json", host: "chipmunk.test" },
      body: JSON.stringify({ port: 5000, state: randomString(24), challenge: pkceS256(randomString(64)), name: "x" }),
    });
    expect(r.status).toBe(401);
  });

  test("rejects privileged ports and malformed challenges", async () => {
    const { admin } = await withAdmin();
    const base = { state: randomString(24), challenge: pkceS256(randomString(64)), name: "x" };
    expect((await admin.call("POST", "/api/cli/authorize", { ...base, port: 80 })).status).toBe(400);
    expect((await admin.call("POST", "/api/cli/authorize", { ...base, port: 5000, challenge: "short" })).status).toBe(400);
  });
});

describe("device login", () => {
  test("pending → approved → key, handed out once", async () => {
    const { app, admin } = await withAdmin();
    const start = await admin.call("POST", "/api/cli/device", { name: "server-box", scope: "read" });
    expect(start.body.userCode).toMatch(/^[A-Z]{4}-[A-Z]{4}$/);
    expect(start.body.verificationUri).toBe("http://chipmunk.test/cli/device");
    const { deviceCode, userCode } = start.body;

    expect((await admin.call("POST", "/api/cli/device/token", { deviceCode })).body.error).toBe("authorization_pending");
    expect((await admin.call("POST", "/api/cli/device/token", { deviceCode })).body.error).toBe("slow_down");

    const typed = userCode.toLowerCase().replace("-", " ");
    expect((await admin.call("GET", `/api/cli/device/${encodeURIComponent(typed)}`)).body).toMatchObject({ keyName: "server-box", scope: "read" });
    expect((await admin.call("POST", `/api/cli/device/${userCode}`, { approve: true })).status).toBe(200);

    const tok = await admin.call("POST", "/api/cli/device/token", { deviceCode });
    expect(tok.status).toBe(201);
    expect((await keyClient(app, tok.body.key)("GET", "/api/me")).body.scope).toBe("read");
    expect((await admin.call("POST", "/api/cli/device/token", { deviceCode })).body.error).toBe("invalid_grant");
  });

  test("denied", async () => {
    const { admin } = await withAdmin();
    const { deviceCode, userCode } = (await admin.call("POST", "/api/cli/device", { name: "x" })).body;
    await admin.call("POST", `/api/cli/device/${userCode}`, { approve: false });
    expect((await admin.call("POST", "/api/cli/device/token", { deviceCode })).body.error).toBe("access_denied");
  });
});
