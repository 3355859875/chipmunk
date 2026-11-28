import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ExperimentalLanceIndex } from "../src/retrieval/experimental-lance";
import { ExperimentalWemmPipeline, type PendingCandidate } from "../src/retrieval/experimental-wemm-pipeline";
import { WEMM_MODEL, WEMM_PREPROCESSING, WEMM_REVISION, WEMM_SPACE, WemmClient } from "../src/retrieval/wemm";

let server: ReturnType<typeof Bun.serve>;
let mode = "ok";
let calls = 0;
let received: unknown[] = [];
const vector = (dim: number, first: boolean) => Array.from({ length: dim }, (_, i) => i === (first ? 0 : 1) ? 1 : 0);

beforeAll(() => {
  server = Bun.serve({
    hostname: "127.0.0.1", port: 0,
    async fetch(req) {
      calls++;
      if (mode === "fail" || (mode === "fail_second" && calls === 2)) return new Response("down", { status: 503 });
      if (mode === "slow") { await Bun.sleep(100); return new Response("late"); }
      const body = await req.json() as { dimension: number; inputs: { type: string; text?: string; base64?: string }[] };
      received = body.inputs;
      const vectors = body.inputs.map((x) => vector(body.dimension, x.type === "image" || x.text?.includes("红") === true));
      return Response.json({ model: WEMM_MODEL, revision: mode === "wrong" ? "wrong" : WEMM_REVISION,
        preprocessing: WEMM_PREPROCESSING, dimension: body.dimension,
        vectors: mode === "bad_vector" ? vectors.map((v) => v.map(() => 0)) : vectors });
    },
  });
});
afterAll(() => server.stop(true));
const client = (timeout = 2000) => new WemmClient(`http://127.0.0.1:${server.port}/`, timeout);
const record = (id: string, kbId: string, text: string): PendingCandidate => ({
  chunkId: id, docId: `doc_${id}`, kbId, modality: "text", sourceText: text, searchText: text,
  input: { type: "text", text },
});

describe("WeMM client and LanceDB experiment", () => {
  test("sends text and image bytes and verifies model identity and normalized vectors", async () => {
    mode = "ok";
    const vectors = await client().embed([{ type: "text", text: "红色图像" }, { type: "image", bytes: new Uint8Array([1, 2, 3]) }], 64);
    expect(vectors).toEqual([vector(64, true), vector(64, true)]);
    expect(received).toEqual([{ type: "text", text: "红色图像" }, { type: "image", base64: "AQID" }]);
    mode = "wrong";
    await expect(client().embed([{ type: "text", text: "x" }], 64)).rejects.toThrow("does not match");
    mode = "bad_vector";
    await expect(client().embed([{ type: "text", text: "x" }], 64)).rejects.toThrow("not normalized");
    mode = "fail";
    await expect(client().embed([{ type: "text", text: "x" }], 64)).rejects.toThrow("HTTP 503");
    mode = "slow";
    await expect(client(10).embed([{ type: "text", text: "x" }], 64)).rejects.toThrow("timed out");
    mode = "ok";
  });

  test("embeds and searches images and text with authorization before ranking", async () => {
    const path = mkdtempSync(join(tmpdir(), "chipmunk-wemm-"));
    const pipeline = await ExperimentalWemmPipeline.open(path, client(), 64);
    await pipeline.append([
      record("private", "private", "红色内部文档"),
      record("text", "allowed", "蓝色文档"),
      { chunkId: "image", docId: "doc_image", kbId: "allowed", modality: "image", sourceText: "图片原文", searchText: "图片",
        input: { type: "image", bytes: new Uint8Array([1, 2, 3]) } },
    ]);
    const hits = await pipeline.search("红色方块", ["allowed"], 2);
    expect(hits.map((h) => h.chunkId)).toEqual(["image", "text"]);
    expect(hits[0]!.sourceText).toBe("图片原文");
    const before = calls;
    expect(await pipeline.search("红色", [])).toEqual([]);
    expect(calls).toBe(before);
    pipeline.close();
    // The same dimension under another model revision cannot see these vectors.
    const other = await ExperimentalLanceIndex.open(path, 64, { ...WEMM_SPACE, revision: "a".repeat(40) });
    expect(await other.search(vector(64, true), ["allowed"])).toEqual([]);
    other.close();
  });

  test("an inference failure before the final batch leaves no partial index write", async () => {
    const path = mkdtempSync(join(tmpdir(), "chipmunk-wemm-"));
    const pipeline = await ExperimentalWemmPipeline.open(path, client(), 64);
    await pipeline.append([record("existing", "allowed", "红色")]);
    calls = 0;
    mode = "fail_second";
    await expect(pipeline.append(Array.from({ length: 9 }, (_, i) => record(`new${i}`, "allowed", "蓝色")))).rejects.toThrow("HTTP 503");
    mode = "ok";
    expect((await pipeline.search("红色", ["allowed"])).map((h) => h.chunkId)).toEqual(["existing"]);
    await expect(pipeline.append([{ ...record("x", "allowed", "x"), modality: "image" }])).rejects.toThrow("modality");
    pipeline.close();
  });
});
