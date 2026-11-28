import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { ChipmunkClient } from "@chipmunk/sdk";
import { loadConfig } from "../src/config";
import { WEMM_MODEL, WEMM_PREPROCESSING, WEMM_REVISION } from "../src/retrieval/wemm";
import { anonClient, keyClient, withAdmin } from "./helpers";

let site: ReturnType<typeof Bun.serve>;
let mode = "ok";
let release: (() => void) | undefined;
let started: (() => void) | undefined;
let captured: unknown;

beforeAll(() => {
  site = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(req) {
    captured = await req.json();
    if (mode === "hold") {
      started?.();
      await new Promise<void>((r) => { release = r; });
    }
    if (mode === "invalid") return new Response("bad image", { status: 422 });
    if (mode === "down") return new Response("down", { status: 503 });
    const body = captured as { dimension: number };
    return Response.json({ model: WEMM_MODEL, revision: mode === "wrong" ? "different" : WEMM_REVISION,
      preprocessing: WEMM_PREPROCESSING, dimension: body.dimension,
      vectors: [[1, ...new Array(body.dimension - 1).fill(0)]] });
  } });
});
afterAll(() => site.stop(true));
const url = () => `http://127.0.0.1:${site.port}`;
const textBody = { input: { type: "text", text: "private text" }, dimension: 64 };

describe("embedding API", () => {
  test("requires authentication and is disabled unless configured", async () => {
    const { app, admin } = await withAdmin();
    expect((await anonClient(app)("POST", "/api/embeddings", textBody)).status).toBe(401);
    const r = await admin.call("POST", "/api/embeddings", textBody);
    expect(r.status).toBe(503);
    expect(r.body.error).toBe("embedding_unavailable");
  });

  test("forwards a single text or image, works with a read key, and audits metadata only", async () => {
    mode = "ok";
    const { app, admin, db } = await withAdmin({ wemmUrl: url() });
    const response = await admin.call("POST", "/api/embeddings", textBody);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ model: WEMM_MODEL, revision: WEMM_REVISION, dimension: 64 });
    expect(response.body.vector).toHaveLength(64);
    expect(captured).toEqual({ inputs: [textBody.input], dimension: 64 });
    const key = (await admin.call("POST", "/api/keys", { name: "reader", scope: "read" })).body.key;
    const image = await keyClient(app, key)("POST", "/api/embeddings", { input: { type: "image", base64: "AQID" }, dimension: 128 });
    expect(image.status).toBe(200);
    expect(image.body.vector).toHaveLength(128);
    expect(captured).toEqual({ inputs: [{ type: "image", base64: "AQID" }], dimension: 128 });
    const testFetch = ((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => Promise.resolve(app.request(input, init))) as typeof fetch;
    const sdk = new ChipmunkClient({ server: "http://chipmunk.test", apiKey: key, fetch: testFetch });
    expect((await sdk.embed({ type: "text", text: "SDK query" }, 64)).vector).toHaveLength(64);
    const entries = db.query("SELECT detail FROM audit_log WHERE action = 'embedding.created' ORDER BY id").all() as { detail: string }[];
    expect(entries).toHaveLength(3);
    expect(entries[0]!.detail).not.toContain("private text");
    expect(JSON.parse(entries[1]!.detail)).toEqual({ modality: "image", dimension: 128 });
  });

  test("rejects bad input and does not expose upstream errors or accept another model", async () => {
    const { admin } = await withAdmin({ wemmUrl: url() });
    expect((await admin.call("POST", "/api/embeddings", { input: { type: "image", base64: "%%%" } })).body.error).toBe("invalid_field");
    expect((await admin.call("POST", "/api/embeddings", { input: { type: "text", text: "  " } })).body.error).toBe("invalid_field");
    mode = "invalid";
    expect((await admin.call("POST", "/api/embeddings", { input: { type: "image", base64: "AQID" } })).body.error).toBe("invalid_field");
    mode = "wrong";
    expect((await admin.call("POST", "/api/embeddings", textBody)).body.error).toBe("embedding_unavailable");
    mode = "down";
    expect((await admin.call("POST", "/api/embeddings", textBody)).body.error).toBe("embedding_unavailable");
    mode = "ok";
  });

  test("limits concurrent inference and releases the slot when it finishes", async () => {
    const { admin } = await withAdmin({ wemmUrl: url() });
    mode = "hold";
    const entered = new Promise<void>((r) => { started = r; });
    const first = admin.call("POST", "/api/embeddings", textBody);
    await entered;
    const second = await admin.call("POST", "/api/embeddings", textBody);
    expect(second.status).toBe(429);
    expect(second.body.error).toBe("embedding_busy");
    mode = "ok";
    release?.();
    expect((await first).status).toBe(200);
    expect((await admin.call("POST", "/api/embeddings", textBody)).status).toBe(200);
  });

  test("validates optional service configuration", () => {
    expect(loadConfig({}).wemmUrl).toBeNull();
    expect(() => loadConfig({ CHIPMUNK_WEMM_URL: "file:///private" })).toThrow("CHIPMUNK_WEMM_URL");
    expect(() => loadConfig({ CHIPMUNK_WEMM_URL: "https://user:password@example.com" })).toThrow("CHIPMUNK_WEMM_URL");
    expect(() => loadConfig({ CHIPMUNK_WEMM_TIMEOUT_MS: "0" })).toThrow("CHIPMUNK_WEMM_TIMEOUT_MS");
  });
});
