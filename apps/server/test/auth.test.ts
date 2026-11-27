import { describe, expect, test } from "bun:test";
import { Browser, SETUP, keyClient, makeServer, withAdmin } from "./helpers";

describe("first-run setup", () => {
  test("needs the setup code, then closes", async () => {
    const { app } = makeServer();
    const b = new Browser(app);
    expect((await b.call("GET", "/api/setup")).body).toEqual({ needsSetup: true });
    expect((await b.call("POST", "/api/setup", { token: "WRONGONE", username: "root", password: "correct horse" })).status).toBe(403);
    const ok = await b.call("POST", "/api/setup", { token: SETUP.toLowerCase(), username: "root", password: "correct horse" });
    expect(ok.status).toBe(201);
    expect((await b.call("GET", "/api/me")).body.user).toMatchObject({ username: "root", role: "admin" });
    expect((await b.call("GET", "/api/setup")).body).toEqual({ needsSetup: false });
    expect((await new Browser(app).call("POST", "/api/setup", { token: SETUP, username: "evil", password: "12345678" })).status).toBe(409);
  });

  test("rejects short passwords and bad usernames", async () => {
    const b = new Browser(makeServer().app);
    expect((await b.call("POST", "/api/setup", { token: SETUP, username: "root", password: "short" })).status).toBe(400);
    expect((await b.call("POST", "/api/setup", { token: SETUP, username: "no spaces", password: "long enough" })).status).toBe(400);
  });
});

describe("sessions", () => {
  test("login, me, logout", async () => {
    const { app } = await withAdmin();
    const b = new Browser(app);
    expect((await b.call("GET", "/api/me")).status).toBe(401);
    expect((await b.call("POST", "/api/auth/login", { username: "root", password: "nope nope" })).status).toBe(401);
    const r = await b.call("POST", "/api/auth/login", { username: "ROOT", password: "correct horse" });
    expect(r.status).toBe(200);
    expect((await b.call("GET", "/api/me")).body.via).toBe("session");
    await b.call("POST", "/api/auth/logout");
    expect((await b.call("GET", "/api/me")).status).toBe(401);
  });

  test("locks out after repeated failures", async () => {
    const { app } = await withAdmin();
    const b = new Browser(app);
    for (let i = 0; i < 10; i++) await b.call("POST", "/api/auth/login", { username: "root", password: "wrong pass" });
    const r = await b.call("POST", "/api/auth/login", { username: "root", password: "correct horse" });
    expect(r.status).toBe(429);
  });

  test("cross-site writes with the cookie are refused", async () => {
    const { admin } = await withAdmin();
    const r = await admin.call("POST", "/api/keys", { name: "x" }, { origin: "http://evil.test" });
    expect(r.status).toBe(403);
    const r2 = await admin.call("POST", "/api/keys", { name: "x" }, { origin: "", "sec-fetch-site": "cross-site" });
    expect(r2.status).toBe(403);
  });

  test("changing the password signs out other sessions", async () => {
    const { app, admin } = await withAdmin();
    const other = new Browser(app);
    await other.call("POST", "/api/auth/login", { username: "root", password: "correct horse" });
    expect((await admin.call("POST", "/api/me/password", { current: "correct horse", next: "battery staple" })).status).toBe(200);
    expect((await other.call("GET", "/api/me")).status).toBe(401);
    expect((await admin.call("GET", "/api/me")).status).toBe(200);
  });
});

describe("API keys", () => {
  test("issue, use, list, revoke", async () => {
    const { app, admin } = await withAdmin();
    const issued = await admin.call("POST", "/api/keys", { name: "laptop", scope: "read" });
    expect(issued.status).toBe(201);
    const key: string = issued.body.key;
    expect(key).toMatch(/^sk-chipmunk-[A-Za-z0-9]{40}$/);
    expect(issued.body.info.preview).toBe(key.slice(0, 16));

    const call = keyClient(app, key);
    expect((await call("GET", "/api/me")).body).toMatchObject({ via: "key", scope: "read" });

    const list = await admin.call("GET", "/api/keys");
    expect(list.body.keys).toHaveLength(1);
    expect(JSON.stringify(list.body)).not.toContain(key);

    expect((await admin.call("DELETE", `/api/keys/${issued.body.info.id}`)).status).toBe(200);
    expect((await call("GET", "/api/me")).status).toBe(401);
  });

  test("keys cannot manage accounts or other keys", async () => {
    const { app, admin } = await withAdmin();
    const { body } = await admin.call("POST", "/api/keys", { name: "k", scope: "write" });
    const call = keyClient(app, body.key);
    expect((await call("GET", "/api/users")).status).toBe(403);
    expect((await call("POST", "/api/keys", { name: "more" })).status).toBe(403);
  });

  test("a bad key is an error even with a valid cookie", async () => {
    const { admin } = await withAdmin();
    const r = await admin.call("GET", "/api/me", undefined, { authorization: "Bearer sk-chipmunk-nope" });
    expect(r.status).toBe(401);
  });

  test("a key revokes itself", async () => {
    const { app, admin } = await withAdmin();
    const { body } = await admin.call("POST", "/api/keys", { name: "k" });
    const call = keyClient(app, body.key);
    expect((await call("POST", "/api/keys/self/revoke")).status).toBe(200);
    expect((await call("GET", "/api/me")).status).toBe(401);
  });

  test("disabling a user stops their keys and sessions", async () => {
    const { app, admin } = await withAdmin();
    const u = (await admin.call("POST", "/api/users", { username: "amy", password: "amy password" })).body.user;
    const amy = new Browser(app);
    await amy.call("POST", "/api/auth/login", { username: "amy", password: "amy password" });
    const key = (await amy.call("POST", "/api/keys", { name: "k" })).body.key;
    await admin.call("PATCH", `/api/users/${u.id}`, { disabled: true });
    expect((await amy.call("GET", "/api/me")).status).toBe(401);
    expect((await keyClient(app, key)("GET", "/api/me")).status).toBe(401);
  });

  test("the last admin cannot be demoted", async () => {
    const { admin } = await withAdmin();
    const me = (await admin.call("GET", "/api/me")).body.user;
    expect((await admin.call("PATCH", `/api/users/${me.id}`, { role: "member" })).status).toBe(409);
  });
});
