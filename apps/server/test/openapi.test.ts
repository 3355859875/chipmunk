import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { OPENAPI_FILE, openApiText } from "../src/export-openapi";
import { Browser, anonClient, makeServer, withAdmin } from "./helpers";

type Op = { summary?: string; tags?: string[]; security?: Record<string, string[]>[]; responses: Record<string, unknown> };

describe("OpenAPI", () => {
  test("/api/openapi.json describes every endpoint, with tags, a summary and who may call it", async () => {
    const { app } = makeServer();
    const r = await anonClient(app)("GET", "/api/openapi.json");
    expect(r.status).toBe(200);
    expect(r.body.openapi).toBe("3.1.0");
    const schemes = Object.keys(r.body.components.securitySchemes).sort();
    expect(schemes).toEqual(["apiKey", "session"]);
    const ops = Object.values(r.body.paths as Record<string, Record<string, Op>>).flatMap((p) => Object.values(p));
    expect(ops.length).toBeGreaterThan(40);
    for (const op of ops) {
      expect(op.summary).toBeTruthy();
      expect(op.tags?.length).toBe(1);
      expect(Array.isArray(op.security)).toBe(true);
      for (const s of op.security!) for (const k of Object.keys(s)) expect(schemes).toContain(k);
    }
  });

  test("docs/openapi.json is up to date (run: bun run openapi)", async () => {
    expect(readFileSync(OPENAPI_FILE, "utf8")).toBe(await openApiText());
  });

  test("requests are checked against the same schemas, and fail as { error, message }", async () => {
    const { admin } = await withAdmin();
    expect((await admin.call("POST", "/api/kbs", { slug: "Bad Slug", name: "x" })).body)
      .toEqual({ error: "invalid_field", message: "slug has an invalid format" });
    expect((await admin.call("POST", "/api/users", { username: "amy" })).body)
      .toEqual({ error: "invalid_field", message: "password is required" });
    expect((await admin.call("POST", "/api/keys", { name: "k", ttlDays: 1.5 })).body.error).toBe("invalid_field");
    expect((await admin.call("PUT", "/api/kbs/x/members", [1, 2])).body)
      .toEqual({ error: "invalid_body", message: "Expected a JSON object" });
  });

  test("malformed JSON and the wrong content type are invalid_body", async () => {
    const { app } = makeServer();
    const b = new Browser(app);
    const bad = await app.request("http://chipmunk.test/api/auth/login", {
      method: "POST", headers: { host: "chipmunk.test", "content-type": "application/json" }, body: "{oops",
    });
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toBe("invalid_body");
    const text = await app.request("http://chipmunk.test/api/auth/login", {
      method: "POST", headers: { host: "chipmunk.test", "content-type": "text/plain" }, body: "hi",
    });
    expect(text.status).toBe(415);
    expect((await text.json()).error).toBe("invalid_body");
    expect((await b.call("GET", "/api/nope")).body.error).toBe("not_found");
  });
});
