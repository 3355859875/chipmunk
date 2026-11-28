import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ExperimentalLanceIndex, WEMM_4B, type Candidate } from "../src/retrieval/experimental-lance";

const vector = (first: number, second: number, dimensions = 2560) => [first, second, ...new Array(dimensions - 2).fill(0)];
const row = (chunkId: string, kbId: string, vec: number[], modality: "text" | "image" = "text"): Candidate => ({
  chunkId, kbId, docId: `doc_${chunkId}`, modality, sourceText: `原文 ${chunkId}`,
  searchText: `带上下文 ${chunkId}`, vector: vec,
});

describe("experimental LanceDB index", () => {
  test("persists text and image vectors and filters authorized libraries before ranking", async () => {
    const path = mkdtempSync(join(tmpdir(), "chipmunk-lance-"));
    let index = await ExperimentalLanceIndex.open(path);
    expect(index.model).toBe(WEMM_4B);
    expect(index.dimension).toBe(2560);
    await index.append([
      row("secret", "kb_secret", vector(1, 0)),
      row("image", "kb_allowed", vector(0.8, 0.2), "image"),
      row("note", "kb_allowed", vector(0, 1)),
    ]);
    const hits = await index.search(vector(1, 0), ["kb_allowed"], 1);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ chunkId: "image", kbId: "kb_allowed", modality: "image", sourceText: "原文 image", searchText: "带上下文 image" });
    expect(hits[0]!.distance).toBeGreaterThan(0);
    expect(await index.search(vector(1, 0), [])).toEqual([]);
    index.close();
    index = await ExperimentalLanceIndex.open(path);
    expect((await index.search(vector(1, 0), ["kb_secret"]))[0]!.chunkId).toBe("secret");
    index.close();
  });

  test("rejects invalid vectors and filter expressions, and isolates dimensions", async () => {
    const path = mkdtempSync(join(tmpdir(), "chipmunk-lance-"));
    await expect(ExperimentalLanceIndex.open(path, 999)).rejects.toThrow("Unsupported");
    const full = await ExperimentalLanceIndex.open(path);
    await expect(full.append([row("bad", "kb", [1, 0])])).rejects.toThrow("2560-dimensional");
    await expect(full.append([row("bad", "kb", vector(Infinity, 0))])).rejects.toThrow("finite");
    await expect(full.append([row("bad", "kb", vector(1e100, 0))])).rejects.toThrow("finite");
    await expect(full.search(vector(0, 0), ["kb"])).rejects.toThrow("nonzero");
    await expect(full.search(vector(1, 0), ["kb' OR true --"])).rejects.toThrow("Invalid identifier");
    await full.append([row("full", "kb", vector(1, 0))]);
    const small = await ExperimentalLanceIndex.open(path, 64);
    await small.append([row("small", "kb", vector(1, 0, 64))]);
    expect((await small.search(vector(1, 0, 64), ["kb"])).map((h) => h.chunkId)).toEqual(["small"]);
    expect((await full.search(vector(1, 0), ["kb"])).map((h) => h.chunkId)).toEqual(["full"]);
    small.close();
    full.close();
  });
});
