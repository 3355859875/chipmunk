/*
 * Manual end-to-end smoke test against the locally running WeMM service.
 * It creates a scratch LanceDB under the OS temp directory, never the app data.
 */
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { ExperimentalWemmPipeline, type PendingCandidate } from "../apps/server/src/retrieval/experimental-wemm-pipeline";
import { WemmClient, WEMM_MODEL, WEMM_REVISION } from "../apps/server/src/retrieval/wemm";

const imagePath = resolve(process.argv[2] ?? "apps/server/test/fixtures/chart.png");
const image = new Uint8Array(readFileSync(imagePath));
const serviceUrl = process.env.WEMM_URL ?? "http://127.0.0.1:8765";
const dimension = Number(process.env.WEMM_DIMENSION ?? 2560);
const timeoutMs = Number(process.env.WEMM_TIMEOUT_MS ?? 180_000);
const path = mkdtempSync(join(tmpdir(), "chipmunk-wemm-smoke-"));
const client = new WemmClient(serviceUrl, timeoutMs);
const pipeline = await ExperimentalWemmPipeline.open(path, client, dimension);
const rows: PendingCandidate[] = [
  { chunkId: "inspection", docId: "doc_inspection", kbId: "demo", modality: "text", sourceText: "检修逆变器之前，必须切断电源并验电。", searchText: "检修逆变器之前，必须切断电源并验电。", input: { type: "text", text: "检修逆变器之前，必须切断电源并验电。" } },
  { chunkId: "cat", docId: "doc_cat", kbId: "demo", modality: "text", sourceText: "一只猫在沙发上睡觉。", searchText: "一只猫在沙发上睡觉。", input: { type: "text", text: "一只猫在沙发上睡觉。" } },
  { chunkId: "image", docId: "doc_image", kbId: "demo", modality: "image", sourceText: "本地图像", searchText: "本地图像", input: { type: "image", bytes: image } },
];
try {
  const started = performance.now();
  await pipeline.append(rows);
  const hits = await pipeline.search("维修逆变器前应该做什么？", ["demo"]);
  console.log(JSON.stringify({ model: WEMM_MODEL, revision: WEMM_REVISION, dimension, indexed: rows.length,
    elapsedSeconds: Number(((performance.now() - started) / 1000).toFixed(2)),
    hits: hits.map(({ chunkId, modality, distance }) => ({ chunkId, modality, distance })), scratchIndex: path }, null, 2));
} finally {
  pipeline.close();
}
