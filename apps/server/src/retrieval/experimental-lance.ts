import { createHash } from "node:crypto";
import { connect, type Connection, type Table } from "@lancedb/lancedb";
import { DataType, Field, FixedSizeList, Float32, Precision, Schema, Utf8 } from "apache-arrow";

/*
 * Experimental retrieval building block, not wired to the API. Callers must
 * supply knowledge-base IDs already authorized for the current user/key.
 * Writes are append-only: deduplication, deletion, concurrent ingestion and
 * coordination with the authoritative metadata store are not implemented.
 */
export const WEMM_4B = "tencent/WeMM-Embedding-4B";
export const WEMM_4B_DIMENSIONS = [64, 128, 256, 512, 1024, 2560] as const;

export interface Candidate {
  chunkId: string;
  docId: string;
  kbId: string;
  modality: "text" | "image";
  sourceText: string;
  searchText: string;
  vector: number[];
}

export interface Hit extends Omit<Candidate, "vector"> { distance: number }

const idPattern = /^[a-zA-Z0-9_-]{1,128}$/;
const checkId = (id: string) => { if (!idPattern.test(id)) throw new Error("Invalid identifier"); };

function checkVector(vector: number[], dimension: number) {
  if (vector.length !== dimension || vector.some((x) => !Number.isFinite(Math.fround(x))) || !vector.some((x) => Math.fround(x) !== 0)) {
    throw new Error(`Expected a nonzero, finite ${dimension}-dimensional vector`);
  }
}

function schema(dimension: number) {
  return new Schema([
    new Field("chunk_id", new Utf8(), false), new Field("doc_id", new Utf8(), false),
    new Field("kb_id", new Utf8(), false), new Field("modality", new Utf8(), false),
    new Field("source_text", new Utf8(), false), new Field("search_text", new Utf8(), false),
    new Field("vector", new FixedSizeList(dimension, new Field("item", new Float32(), false)), false),
  ]);
}

/** Isolates embedding spaces by model and dimension; no cross-model similarity. */
export class ExperimentalLanceIndex {
  private constructor(private db: Connection, private table: Table, readonly model: string, readonly dimension: number) {}

  static async open(path: string, dimension = 2560): Promise<ExperimentalLanceIndex> {
    if (!WEMM_4B_DIMENSIONS.some((d) => d === dimension)) throw new Error("Unsupported WeMM-Embedding-4B dimension");
    const key = createHash("sha256").update(`${WEMM_4B}:${dimension}`).digest("hex").slice(0, 16);
    const db = await connect(path, { readConsistencyInterval: 0 });
    try {
      const name = `chunks_${key}`;
      const table = (await db.tableNames()).includes(name) ? await db.openTable(name) : await db.createEmptyTable(name, schema(dimension));
      const actual = await table.schema();
      const vector = actual.fields.find((f) => f.name === "vector");
      const type = vector?.type;
      if (!type || !DataType.isFixedSizeList(type) || type.listSize !== dimension
        || !DataType.isFloat(type.children[0]?.type) || type.children[0].type.precision !== Precision.SINGLE) {
        throw new Error("Incompatible vector index schema");
      }
      return new ExperimentalLanceIndex(db, table, WEMM_4B, dimension);
    } catch (e) {
      db.close();
      throw e;
    }
  }

  /** Append-only research fixture; callers must not use this as an ingestion queue. */
  async append(records: Candidate[]): Promise<void> {
    if (!records.length) return;
    const rows = records.map((r) => {
      checkId(r.chunkId); checkId(r.docId); checkId(r.kbId); checkVector(r.vector, this.dimension);
      if (r.modality !== "text" && r.modality !== "image") throw new Error("Unsupported modality");
      return { chunk_id: r.chunkId, doc_id: r.docId, kb_id: r.kbId, modality: r.modality,
        source_text: r.sourceText, search_text: r.searchText, vector: r.vector };
    });
    await this.table.add(rows);
  }

  async search(vector: number[], authorizedKbIds: string[], limit = 10): Promise<Hit[]> {
    checkVector(vector, this.dimension);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error("Invalid search limit");
    if (!authorizedKbIds.length) return [];
    if (authorizedKbIds.length > 1000) throw new Error("Too many knowledge bases");
    authorizedKbIds.forEach(checkId);
    const ids = [...new Set(authorizedKbIds)];
    const filter = `kb_id IN (${ids.map((id) => `'${id}'`).join(", ")})`;
    // Default LanceDB filtering happens before nearest-neighbor selection.
    const rows = await this.table.vectorSearch(vector).where(filter).distanceType("cosine").limit(limit)
      .select(["chunk_id", "doc_id", "kb_id", "modality", "source_text", "search_text", "_distance"]).toArray();
    return rows.map((r) => ({ chunkId: r.chunk_id, docId: r.doc_id, kbId: r.kb_id, modality: r.modality,
      sourceText: r.source_text, searchText: r.search_text, distance: r._distance }));
  }

  close() { this.table.close(); this.db.close(); }
}
