import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../../../apps/server/src/app";
import { loadConfig } from "../../../apps/server/src/config";
import { openDb } from "../../../apps/server/src/db";
import { run, type IO } from "../src/cli";

// A real server on a free port, an admin signed in, one knowledge base.
let server: ReturnType<typeof Bun.serve>;
let base = "";
let cookie = "";
const dir = mkdtempSync(join(tmpdir(), "chipmunk-cli-"));
// DISPLAY: on Linux CI the CLI would otherwise switch to a device code.
const env = { CHIPMUNK_CONFIG: join(dir, "config.json"), DISPLAY: ":0" };

async function asAdmin(method: string, path: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: { "content-type": "application/json", origin: base, cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const set = res.headers.get("set-cookie")?.match(/chipmunk_session=[^;]+/);
  if (set) cookie = set[0];
  return { status: res.status, body: await res.json().catch(() => null) };
}

beforeAll(async () => {
  const { app } = createApp({ db: openDb(":memory:"), config: { ...loadConfig({}), dataDir: mkdtempSync(join(tmpdir(), "chipmunk-cli-test-")), webDist: null }, setupToken: "BCDFGHJK" });
  server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: app.fetch });
  base = `http://127.0.0.1:${server.port}`;
  await asAdmin("POST", "/api/setup", { token: "BCDFGHJK", username: "root", password: "correct horse" });
  await asAdmin("POST", "/api/kbs", { slug: "notes", name: "Notes" });
  await asAdmin("POST", "/api/kbs/notes/docs", { content: "# 晴空系数\n\n晴空系数是实测功率与晴空功率之比。" });
});
afterAll(() => server.stop(true));

function io(extra: Partial<IO> = {}) {
  const out: string[] = [], err: string[] = [];
  const it: IO = {
    out: (s) => out.push(s), err: (s) => err.push(s), env, readStdin: async () => "",
    // The "browser": the signed-in admin approves, then follows the redirect to the CLI.
    open: async (url) => {
      const u = new URL(url);
      expect(u.pathname).toBe("/cli/authorize");
      const p = Object.fromEntries(u.searchParams);
      const r = await asAdmin("POST", "/api/cli/authorize", { ...p, port: Number(p.port) });
      await fetch(r.body.redirect);
      return true;
    },
    ...extra,
  };
  return { it, out, err };
}

describe("chipmunk CLI against a live server", () => {
  test("not signed in → exit 3", async () => {
    const { it, err } = io();
    expect(await run(["whoami"], it)).toBe(3);
    expect(err.join()).toContain("Not signed in");
  });

  test("browser login saves a key readable only by the user", async () => {
    const { it, out } = io();
    expect(await run(["login", "--server", base.replace("http://", ""), "--scope", "write", "--name", "e2e"], it)).toBe(0);
    expect(out.join()).toContain("Signed in");
    const saved = JSON.parse(readFileSync(env.CHIPMUNK_CONFIG, "utf8"));
    expect(saved).toMatchObject({ server: base, username: "root", keyName: "e2e", scope: "write" });
    expect(saved.apiKey).toStartWith("sk-chipmunk-");
    expect(statSync(env.CHIPMUNK_CONFIG).mode & 0o777).toBe(0o600);
  });

  test("whoami, kb list, search, add, get", async () => {
    let r = io();
    expect(await run(["whoami", "--json"], r.it)).toBe(0);
    expect(JSON.parse(r.out[0]!)).toMatchObject({ via: "key", scope: "write", user: { username: "root" } });

    r = io();
    await run(["kb", "list"], r.it);
    expect(r.out.join()).toContain("notes");

    r = io();
    await run(["search", "晴空", "--json"], r.it);
    const hits = JSON.parse(r.out[0]!).hits;
    expect(hits[0].title).toBe("晴空系数");

    r = io({ readStdin: async () => "# From stdin\n\nlinks to [[晴空系数]]" });
    expect(await run(["add", "-", "--kb", "notes", "--json"], r.it)).toBe(0);
    const id = JSON.parse(r.out[0]!).doc.id;

    r = io();
    await run(["get", id], r.it);
    expect(r.out[0]).toContain("# From stdin");

    // A Word file: its picture becomes an image document; the second time is a duplicate.
    const docx = join(import.meta.dir, "../../../apps/server/test/fixtures/inspection.docx");
    r = io();
    expect(await run(["add", docx, "--kb", "notes"], r.it)).toBe(0);
    expect(r.out[0]).toContain("with 1 image(s)");
    r = io();
    expect(await run(["add", docx, "--kb", "notes", "--json"], r.it)).toBe(0);
    expect(JSON.parse(r.out[0]!).duplicate).toBe(true);
  });

  test("logout revokes the key on the server", async () => {
    const key = JSON.parse(readFileSync(env.CHIPMUNK_CONFIG, "utf8")).apiKey;
    const r = io();
    expect(await run(["logout"], r.it)).toBe(0);
    expect(r.out.join()).toContain("revoked");
    const me = await fetch(base + "/api/me", { headers: { authorization: `Bearer ${key}` } });
    expect(me.status).toBe(401);
  });

  test("device login, approved from the web", async () => {
    const r = io({ open: async () => false });
    const sleep = async () => {
      // While the CLI waits, the user approves the code it printed.
      const code = r.err.join("\n").match(/[A-Z]{4}-[A-Z]{4}/)?.[0];
      if (code) await asAdmin("POST", `/api/cli/device/${code}`, { approve: true });
    };
    // run() has no sleep hook, so call the flow directly.
    const { loginWithDevice } = await import("../src/login");
    const issued = await loginWithDevice({ server: base, scope: "read", name: "box", log: r.it.err, open: r.it.open, sleep });
    expect(issued.info).toMatchObject({ name: "box", scope: "read" });
  });

  test("unknown server and bad usage", async () => {
    let r = io();
    expect(await run(["login", "--server", "http://127.0.0.1:9"], r.it)).toBe(1);
    r = io();
    expect(await run(["search"], r.it)).toBe(2);
    r = io();
    expect(await run(["--nope"], r.it)).toBe(2);
  });

  test("skill install writes SKILL.md into a folder", async () => {
    const r = io();
    expect(await run(["skill", "install", "--dir", dir], r.it)).toBe(0);
    expect(readFileSync(join(dir, "chipmunk", "SKILL.md"), "utf8")).toContain("name: chipmunk");
  });
});
