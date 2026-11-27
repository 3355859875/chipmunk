import { describe, expect, test } from "bun:test";
import { Browser, keyClient, withAdmin } from "./helpers";

async function world() {
  const s = await withAdmin();
  const { admin, app } = s;
  const kb = (await admin.call("POST", "/api/kbs", { slug: "pv", name: "光伏" })).body.kb;
  const secret = (await admin.call("POST", "/api/kbs", { slug: "secret", name: "Secret" })).body.kb;
  const amyUser = (await admin.call("POST", "/api/users", { username: "amy", password: "amy password" })).body.user;
  await admin.call("PUT", `/api/kbs/${kb.id}/members`, { userId: amyUser.id, role: "reader" });
  await admin.call("POST", "/api/kbs/pv/docs", { content: "# 晴空系数\n\n晴空系数可以作为目标变量。见 [[多站点训练]] 和 [[不存在的笔记]]。" });
  await admin.call("POST", "/api/kbs/pv/docs", { title: "多站点训练", content: "四个站合并训练，参考 [[晴空系数|CSI]]。" });
  await admin.call("POST", "/api/kbs/secret/docs", { content: "# Launch codes\n\n晴空系数 secret plan" });
  const amy = new Browser(app);
  await amy.call("POST", "/api/auth/login", { username: "amy", password: "amy password" });
  return { ...s, kb, secret, amy, amyUser };
}

describe("knowledge bases and access", () => {
  test("members see only their knowledge bases", async () => {
    const { admin, amy } = await world();
    expect((await admin.call("GET", "/api/kbs")).body.kbs.map((k: { slug: string }) => k.slug).sort()).toEqual(["pv", "secret"]);
    const mine = (await amy.call("GET", "/api/kbs")).body.kbs;
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ slug: "pv", access: "reader", docCount: 2 });
    expect((await amy.call("GET", "/api/kbs/secret/docs")).status).toBe(404);
  });

  test("search never returns what you cannot read", async () => {
    const { admin, amy } = await world();
    const all = (await admin.call("GET", "/api/search?q=晴空系数")).body.hits;
    expect(new Set(all.map((h: { kbSlug: string }) => h.kbSlug))).toEqual(new Set(["pv", "secret"]));
    const hers = (await amy.call("GET", "/api/search?q=晴空系数")).body.hits;
    expect(hers.length).toBeGreaterThan(0);
    expect(hers.every((h: { kbSlug: string }) => h.kbSlug === "pv")).toBe(true);
    expect(hers[0].snippet).toContain("«");
    expect((await amy.call("GET", "/api/search?q=secret")).body.hits).toEqual([]);
  });

  test("two-character queries (common in Chinese) still match", async () => {
    const { amy } = await world();
    const hits = (await amy.call("GET", "/api/search?q=站点")).body.hits;
    expect(hits.length).toBeGreaterThan(0);
    // title hits rank first; a body hit is highlighted in its snippet
    expect(hits[0].title).toBe("多站点训练");
    expect(hits.some((h: { snippet: string }) => h.snippet.includes("«站点»"))).toBe(true);
  });

  test("readers cannot write; editors can; read keys cannot", async () => {
    const { admin, amy, amyUser, kb, app } = await world();
    expect((await amy.call("POST", "/api/kbs/pv/docs", { content: "x" })).status).toBe(403);
    await admin.call("PUT", `/api/kbs/${kb.id}/members`, { userId: amyUser.id, role: "editor" });
    expect((await amy.call("POST", "/api/kbs/pv/docs", { content: "hello" })).status).toBe(201);
    const readKey = (await amy.call("POST", "/api/keys", { name: "r", scope: "read" })).body.key;
    expect((await keyClient(app, readKey)("POST", "/api/kbs/pv/docs", { content: "x" })).status).toBe(403);
    const writeKey = (await amy.call("POST", "/api/keys", { name: "w", scope: "write" })).body.key;
    expect((await keyClient(app, writeKey)("POST", "/api/kbs/pv/docs", { content: "from cli" })).status).toBe(201);
  });

  test("upload a markdown file", async () => {
    const { admin } = await world();
    const form = new FormData();
    form.set("file", new File(["# From a file\n\nbody"], "note.md", { type: "text/markdown" }));
    const r = await admin.call("POST", "/api/kbs/pv/docs", form);
    expect(r.status).toBe(201);
    expect(r.body.doc).toMatchObject({ title: "From a file", filename: "note.md" });
    const bad = new FormData();
    bad.set("file", new File(["x"], "evil.exe"));
    expect((await admin.call("POST", "/api/kbs/pv/docs", bad)).status).toBe(400);
  });

  test("deleting a knowledge base removes its documents from search", async () => {
    const { admin } = await world();
    await admin.call("DELETE", "/api/kbs/secret");
    expect((await admin.call("GET", "/api/search?q=Launch")).body.hits).toEqual([]);
  });
});

describe("graph", () => {
  test("wikilinks become edges; missing notes become ghosts", async () => {
    const { amy } = await world();
    const g = (await amy.call("GET", "/api/graph")).body;
    const titles = g.nodes.map((n: { title: string }) => n.title).sort();
    expect(titles).toEqual(["不存在的笔记", "多站点训练", "晴空系数"]);
    expect(g.nodes.find((n: { ghost: boolean }) => n.ghost).title).toBe("不存在的笔记");
    // 晴空系数 ↔ 多站点训练 is linked both ways but drawn once
    expect(g.links).toHaveLength(2);
  });
});
