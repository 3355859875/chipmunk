import { describe, expect, test } from "bun:test";
import { purgeAudit } from "../src/lib/audit";
import { Browser, keyClient, withAdmin } from "./helpers";

type Entry = { action: string; actor: { name: string } | null; via: string; keyId: string | null; detail: Record<string, unknown> | null; kb: { name: string | null } | null };

async function log(admin: Browser, query = "") {
  return (await admin.call("GET", `/api/audit${query}`)).body as { entries: Entry[]; next: number | null };
}

describe("audit log", () => {
  test("records who changed what, newest first", async () => {
    const { admin } = await withAdmin();
    await admin.call("POST", "/api/kbs", { slug: "pv", name: "光伏" });
    const amy = (await admin.call("POST", "/api/users", { username: "amy", password: "amy password" })).body.user;
    await admin.call("PUT", "/api/kbs/pv/members", { userId: amy.id, role: "editor" });
    await admin.call("POST", "/api/kbs/pv/docs", { content: "# 规程" });

    const { entries } = await log(admin);
    expect(entries.map((e) => e.action)).toEqual(["doc.created", "kb.member_set", "user.created", "kb.created", "auth.setup"]);
    expect(entries[1]).toMatchObject({ actor: { name: "root" }, via: "session", kb: { name: "光伏" }, detail: { username: "amy", role: "editor" } });
  });

  test("failed and blocked sign-ins are recorded under the name tried", async () => {
    const { admin, app } = await withAdmin();
    const stranger = new Browser(app);
    for (let i = 0; i < 11; i++) await stranger.call("POST", "/api/auth/login", { username: "mallory", password: "wrong password" });
    const { entries } = await log(admin, "?actor=mallory");
    expect(entries.filter((e) => e.action === "auth.login_failed")).toHaveLength(10);
    expect(entries[0]).toMatchObject({ action: "auth.login_blocked", via: "anonymous", actor: { name: "mallory" } });
  });

  test("agent searches and reads are recorded with their key; web browsing is not", async () => {
    const { admin, app } = await withAdmin();
    await admin.call("POST", "/api/kbs", { slug: "pv", name: "光伏" });
    const doc = (await admin.call("POST", "/api/kbs/pv/docs", { content: "# 逆变器\n\n巡检" })).body.doc;
    await admin.call("GET", "/api/search?q=逆变器");
    await admin.call("GET", `/api/docs/${doc.id}`);
    const issued = (await admin.call("POST", "/api/keys", { name: "agent", scope: "read" })).body;
    const agent = keyClient(app, issued.key);
    await agent("GET", "/api/search?q=逆变器");
    await agent("GET", `/api/docs/${doc.id}`);

    const agentEntries = (await log(admin, "?action=agent.")).entries;
    expect(agentEntries.map((e) => e.action)).toEqual(["agent.read", "agent.search"]);
    expect(agentEntries[1]).toMatchObject({ via: "key", keyId: issued.info.id, detail: { q: "逆变器", hits: 1 } });
  });

  test("key issue and revoke, from the web and the CLI", async () => {
    const { admin } = await withAdmin();
    await admin.call("POST", "/api/kbs", { slug: "pv", name: "光伏" });
    const issued = (await admin.call("POST", "/api/keys", { name: "laptop", scope: "write", kbs: ["pv"], ttlDays: 30 })).body;
    await admin.call("DELETE", `/api/keys/${issued.info.id}`);
    const { entries } = await log(admin, "?action=key.");
    expect(entries.map((e) => e.action)).toEqual(["key.revoked", "key.issued"]);
    expect(entries[1]!.detail).toMatchObject({ name: "laptop", scope: "write", kbs: ["pv"], source: "web" });
  });

  test("admins only, and pages", async () => {
    const { admin, app } = await withAdmin();
    for (let i = 0; i < 5; i++) await admin.call("POST", "/api/groups", { name: `g${i}` });
    const first = await log(admin, "?limit=2");
    expect(first.entries).toHaveLength(2);
    const second = await log(admin, `?limit=2&before=${first.next}`);
    expect(second.entries.map((e) => e.action)).toEqual(["group.created", "group.created"]);

    await admin.call("POST", "/api/users", { username: "amy", password: "amy password" });
    const amy = new Browser(app);
    await amy.call("POST", "/api/auth/login", { username: "amy", password: "amy password" });
    expect((await amy.call("GET", "/api/audit")).status).toBe(403);
  });

  test("entries cannot be changed; old ones are purged", async () => {
    const { admin, db } = await withAdmin();
    await admin.call("POST", "/api/groups", { name: "ops" });
    expect(() => db.exec("UPDATE audit_log SET action = 'x'")).toThrow();
    db.exec("DROP TRIGGER audit_no_update");
    db.exec("UPDATE audit_log SET at = '2020-01-01T00:00:00.000Z' WHERE action = 'auth.setup'");
    expect(purgeAudit(db, 365)).toBe(1);
    expect(purgeAudit(db, 0)).toBe(0);
  });

  test("CSV export quotes cells and defuses formulas", async () => {
    const { admin, app } = await withAdmin();
    await admin.call("POST", "/api/groups", { name: "=HYPERLINK(\"x\")" });
    const res = await app.request("http://chipmunk.test/api/audit/export.csv", { headers: { host: "chipmunk.test", cookie: admin.cookie } });
    expect(res.headers.get("content-type")).toContain("text/csv");
    const text = await res.text();
    expect(text.split("\r\n")[0]).toBe("﻿id,at,actor,via,keyId,action,kb,target,detail,ip");
    expect(text).toContain("group.created");
    expect(text).not.toMatch(/,"=HYPERLINK/);
  });
});
