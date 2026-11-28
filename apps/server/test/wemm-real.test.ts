import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ExperimentalWemmPipeline } from "../src/retrieval/experimental-wemm-pipeline";
import { WemmClient } from "../src/retrieval/wemm";

// Opt-in: start services/wemm with real weights before setting WEMM_REAL_URL.
// The default test suite never downloads or starts a model.
test.skipIf(!process.env.WEMM_REAL_URL)("real WeMM text and image embeddings work with LanceDB", async () => {
  const indexDir = mkdtempSync(join(tmpdir(), "chipmunk-wemm-real-"));
  const image = new Uint8Array(readFileSync(join(import.meta.dir, "fixtures/chart.png")));
  const client = new WemmClient(process.env.WEMM_REAL_URL!, 600_000);
  const pipeline = await ExperimentalWemmPipeline.open(indexDir, client);
  try {
    await pipeline.append([
      { chunkId: "inspection", docId: "doc_inspection", kbId: "public", modality: "text", sourceText: "检修前切断电源。", searchText: "检修前切断电源。", input: { type: "text", text: "检修逆变器之前，必须切断电源并验电。" } },
      { chunkId: "cat", docId: "doc_cat", kbId: "public", modality: "text", sourceText: "猫在沙发上睡觉。", searchText: "猫在沙发上睡觉。", input: { type: "text", text: "一只猫在沙发上睡觉。" } },
      { chunkId: "chart", docId: "doc_chart", kbId: "public", modality: "image", sourceText: "测试图片", searchText: "测试图片", input: { type: "image", bytes: image } },
      { chunkId: "private", docId: "doc_private", kbId: "private", modality: "text", sourceText: "检修前断电。", searchText: "检修前断电。", input: { type: "text", text: "维修逆变器之前一定要断开电源。" } },
    ]);
    const hits = await pipeline.search("维修逆变器前应该做什么？", ["public"], 4);
    expect(hits.map((hit) => hit.chunkId).sort()).toEqual(["cat", "chart", "inspection"]);
    expect(hits.every((hit) => Number.isFinite(hit.distance))).toBe(true);
    console.log("Real WeMM smoke test cosine distances:", hits.map(({ chunkId, distance }) => ({ chunkId, distance })));
  } finally {
    pipeline.close();
  }
}, 900_000);
