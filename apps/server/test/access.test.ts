import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { migrate } from "../src/db";
import { Browser, anonClient, keyClient, withAdmin } from "./helpers";

async function world() {
  const s = await withAdmin();
  const { admin, app } = s;
  const pv = (await admin.call("POST", "/api/kbs", { slug: "pv", name: "光伏" })).body.kb;
  const hr = (await admin.call("POST", "/api/kbs", { slug: "hr", name: "人事" })).body.kb;
  await admin.call("POST", "/api/kbs/pv/docs", { content: "# 逆变器\n\n逆变器巡检规程" });
  await admin.call("POST", "/api/kbs/hr/docs", { content: "# 薪酬\n\n薪酬与巡检补贴" });
  const bob = (await admin.call("POST", "/api/users", { username: "bob", password: "bob password" })).body.user;
  const ops = (await admin.call("POST", "/api/groups", { name: "运维部" })).body.group;
  const browser = new Browser(app);
  await browser.call("POST", "/api/auth/login", { username: "bob", password: "bob password" });
  return { ...s, pv, hr, bob, ops, browser };
}

const slugs = (r: { body: { kbs: { slug: string }[] } }) => r.body.kbs.map((k) => k.slug).sort();

describe("groups", () => {
  test("a group's role reaches its members and goes when they leave", async () => {
    const { admin, browser, bob, ops } = await world();
    expect(slugs(await browser.call("GET", "/api/kbs"))).toEqual([]);

    await admin.call("PUT", `/api/groups/${ops.id}/members/${bob.id}`);
    await admin.call("PUT", "/api/kbs/pv/groups", { groupId: ops.id, role: "reader" });
    expect(slugs(await browser.call("GET", "/api/kbs"))).toEqual(["pv"]);
    expect((await browser.call("GET", "/api/search?q=巡检")).body.hits.map((h: { kbSlug: string }) => h.kbSlug)).toEqual(["pv"]);

    await admin.call("DELETE", `/api/groups/${ops.id}/members/${bob.id}`);
    expect(slugs(await browser.call("GET", "/api/kbs"))).toEqual([]);
    expect((await browser.call("GET", "/api/kbs/pv/docs")).status).toBe(404);
  });

  test("the higher of a personal and a group role wins", async () => {
    const { admin, browser, bob, ops } = await world();
    await admin.call("PUT", `/api/groups/${ops.id}/members/${bob.id}`);
    await admin.call("PUT", "/api/kbs/pv/groups", { groupId: ops.id, role: "editor" });
    await admin.call("PUT", "/api/kbs/pv/members", { userId: bob.id, role: "reader" });
    expect((await browser.call("GET", "/api/kbs/pv")).body.kb.access).toBe("editor");
    expect((await browser.call("POST", "/api/kbs/pv/docs", { content: "group editor" })).status).toBe(201);
  });

  test("deleting a group removes its grants", async () => {
    const { admin, browser, bob, ops } = await world();
    await admin.call("PUT", `/api/groups/${ops.id}/members/${bob.id}`);
    await admin.call("PUT", "/api/kbs/pv/groups", { groupId: ops.id, role: "reader" });
    await admin.call("DELETE", `/api/groups/${ops.id}`);
    expect(slugs(await browser.call("GET", "/api/kbs"))).toEqual([]);
  });

  test("group names are unique, case-insensitively", async () => {
    const { admin } = await world();
    await admin.call("POST", "/api/groups", { name: "Ops" });
    expect((await admin.call("POST", "/api/groups", { name: "ops" })).status).toBe(409);
  });

  test("only admins manage groups; anyone signed in sees the directory", async () => {
    const { browser } = await world();
    expect((await browser.call("POST", "/api/groups", { name: "x" })).status).toBe(403);
    expect((await browser.call("GET", "/api/groups")).status).toBe(403);
    const dir = (await browser.call("GET", "/api/directory")).body;
    expect(dir.users.map((u: { username: string }) => u.username).sort()).toEqual(["bob", "root"]);
    expect(dir.groups[0]).toMatchObject({ name: "运维部", memberCount: 0 });
    expect(JSON.stringify(dir)).not.toContain("password");
  });
});

describe("knowledge base managers", () => {
  test("managers manage members and settings of their knowledge base only", async () => {
    const { admin, browser, bob, app } = await world();
    await admin.call("PUT", "/api/kbs/pv/members", { userId: bob.id, role: "manager" });
    const carl = (await admin.call("POST", "/api/users", { username: "carl", password: "carl password" })).body.user;

    expect((await browser.call("PATCH", "/api/kbs/pv", { description: "光伏运维资料" })).status).toBe(200);
    const r = await browser.call("PUT", "/api/kbs/pv/members", { userId: carl.id, role: "editor" });
    expect(r.status).toBe(200);
    expect(r.body.members.map((m: { username: string }) => m.username).sort()).toEqual(["bob", "carl"]);

    // not elsewhere, and not admin-only actions
    expect((await browser.call("PUT", "/api/kbs/hr/members", { userId: carl.id, role: "reader" })).status).toBe(404);
    expect((await browser.call("DELETE", "/api/kbs/pv")).status).toBe(403);
    expect((await browser.call("POST", "/api/kbs", { slug: "x", name: "x" })).status).toBe(403);

    // and never through an API key
    const key = (await browser.call("POST", "/api/keys", { name: "k", scope: "write" })).body.key;
    expect((await keyClient(app, key)("PUT", "/api/kbs/pv/members", { userId: carl.id, role: "reader" })).status).toBe(403);
  });

  test("editors cannot manage members", async () => {
    const { admin, browser, bob } = await world();
    await admin.call("PUT", "/api/kbs/pv/members", { userId: bob.id, role: "editor" });
    expect((await browser.call("GET", "/api/kbs/pv/members")).status).toBe(403);
    expect((await browser.call("PATCH", "/api/kbs/pv", { name: "x" })).status).toBe(403);
  });

  test("admins see every knowledge base as manager", async () => {
    const { admin } = await world();
    expect((await admin.call("GET", "/api/kbs")).body.kbs.every((k: { access: string }) => k.access === "manager")).toBe(true);
  });
});

describe("limited and expiring keys", () => {
  test("a key limited to some knowledge bases sees nothing else", async () => {
    const { admin, app } = await world();
    const r = await admin.call("POST", "/api/keys", { name: "pv only", scope: "read", kbs: ["pv"] });
    expect(r.status).toBe(201);
    expect(r.body.info.kbs.map((k: { slug: string }) => k.slug)).toEqual(["pv"]);
    const call = keyClient(app, r.body.key);
    expect((await call("GET", "/api/kbs")).body.kbs.map((k: { slug: string }) => k.slug)).toEqual(["pv"]);
    expect((await call("GET", "/api/search?q=巡检")).body.hits.map((h: { kbSlug: string }) => h.kbSlug)).toEqual(["pv"]);
    expect((await call("GET", "/api/kbs/hr/docs")).status).toBe(404);
    expect((await call("GET", "/api/graph")).body.nodes.map((n: { title: string }) => n.title)).toEqual(["逆变器"]);
  });

  test("a limited key never exceeds its user's own access", async () => {
    const { admin, browser, bob, app } = await world();
    await admin.call("PUT", "/api/kbs/pv/members", { userId: bob.id, role: "reader" });
    expect((await browser.call("POST", "/api/keys", { name: "k", kbs: ["hr"] })).body.error).toBe("invalid_kb");
    const key = (await browser.call("POST", "/api/keys", { name: "k", kbs: ["pv"] })).body.key;
    await admin.call("PUT", "/api/kbs/pv/members", { userId: bob.id, role: null });
    expect((await keyClient(app, key)("GET", "/api/kbs")).body.kbs).toEqual([]);
  });

  test("an expired key is refused with key_expired", async () => {
    const { admin, app, db } = await world();
    const r = await admin.call("POST", "/api/keys", { name: "short", ttlDays: 1 });
    expect(Date.parse(r.body.info.expiresAt) - Date.now()).toBeGreaterThan(23 * 3600_000);
    expect((await keyClient(app, r.body.key)("GET", "/api/kbs")).status).toBe(200);
    db.query("UPDATE api_keys SET expires_at = ? WHERE id = ?").run(new Date(Date.now() - 1000).toISOString(), r.body.info.id);
    const res = await keyClient(app, r.body.key)("GET", "/api/kbs");
    expect(res.status).toBe(401);
    expect(res.body.error).toBe("key_expired");
  });

  test("bad grants are refused", async () => {
    const { admin } = await world();
    for (const body of [{ kbs: [] }, { kbs: "pv" }, { ttlDays: 0 }, { ttlDays: 1.5 }, { ttlDays: 99999 }]) {
      expect((await admin.call("POST", "/api/keys", { name: "k", ...body })).status).toBe(400);
    }
  });

  test("device login carries the limit and lifetime to the key", async () => {
    const { admin, app } = await world();
    const anon = anonClient(app);
    const start = (await anon("POST", "/api/cli/device", { name: "box", scope: "read", kbs: ["pv"], ttlDays: 30 })).body;
    const pending = (await admin.call("GET", `/api/cli/device/${start.userCode}`)).body;
    expect(pending).toMatchObject({ kbs: ["pv"], ttlDays: 30 });
    await admin.call("POST", `/api/cli/device/${start.userCode}`, { approve: true });
    const got = (await anon("POST", "/api/cli/device/token", { deviceCode: start.deviceCode })).body;
    expect(got.info.kbs.map((k: { slug: string }) => k.slug)).toEqual(["pv"]);
    expect(got.info.expiresAt).toBeTruthy();
  });
});

describe("migrations", () => {
  test("v1 members keep their roles after the upgrade", () => {
    const db = new Database(":memory:");
    db.exec("PRAGMA foreign_keys = ON;");
    migrate(db, 1);
    db.exec(`INSERT INTO users VALUES ('u1', 'amy', 'Amy', 'x', 'member', '2026-01-01', NULL);
             INSERT INTO knowledge_bases VALUES ('k1', 'pv', 'PV', '', NULL, '2026-01-01');
             INSERT INTO kb_members VALUES ('k1', 'u1', 'editor');`);
    migrate(db);
    expect(db.query("SELECT rank FROM kb_access WHERE user_id = 'u1'").get()).toEqual({ rank: 2 });
    expect(() => db.exec("INSERT INTO kb_members VALUES ('k1', 'u1', 'owner')")).toThrow();
  });
});

describe("overview", () => {
  test("counts only what the user can see", async () => {
    const { admin, browser, bob, app } = await world();
    await admin.call("PUT", "/api/kbs/pv/members", { userId: bob.id, role: "reader" });
    const key = (await browser.call("POST", "/api/keys", { name: "k" })).body.key;
    await keyClient(app, key)("GET", "/api/search?q=巡检");

    const mine = (await browser.call("GET", "/api/overview")).body;
    expect(mine).toMatchObject({ kbs: 1, docs: 1, activeKeys: 1, agentQueries7d: 1, admin: null });
    expect(mine.recentDocs.map((d: { title: string }) => d.title)).toEqual(["逆变器"]);

    const all = (await admin.call("GET", "/api/overview")).body;
    expect(all).toMatchObject({ kbs: 2, docs: 2, agentQueries7d: 1 });
    expect(all.admin.users).toBe(2);
    expect(all.admin.recentActivity.length).toBeGreaterThan(0);
  });
});
