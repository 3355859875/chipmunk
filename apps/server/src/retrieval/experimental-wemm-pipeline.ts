import { ExperimentalLanceIndex, type Candidate, type Hit } from "./experimental-lance";
import { WEMM_SPACE, WemmClient, type EmbeddingInput } from "./wemm";

export type PendingCandidate = Omit<Candidate, "vector"> & { input: EmbeddingInput };

/**
 * An explicit, isolated indexing experiment; no production routes call this.
 * The underlying index is append-only, so use a fresh scratch directory.
 */
export class ExperimentalWemmPipeline {
  private constructor(private index: ExperimentalLanceIndex, private client: WemmClient) {}

  static async open(path: string, client: WemmClient, dimension = 2560) {
    return new ExperimentalWemmPipeline(await ExperimentalLanceIndex.open(path, dimension, WEMM_SPACE), client);
  }

  async append(items: PendingCandidate[]): Promise<void> {
    if (items.some((item) => item.modality !== item.input.type)) throw new Error("Input modality does not match the record");
    const records: Candidate[] = [];
    // Embed all batches before writing; a service failure cannot leave a partial batch in LanceDB.
    for (let i = 0; i < items.length; i += 8) {
      const batch = items.slice(i, i + 8);
      const vectors = await this.client.embed(batch.map((item) => item.input), this.index.dimension);
      batch.forEach(({ input: _input, ...metadata }, n) => records.push({ ...metadata, vector: vectors[n]! }));
    }
    await this.index.append(records);
  }

  async search(text: string, authorizedKbIds: string[], limit = 10): Promise<Hit[]> {
    if (!authorizedKbIds.length) return [];
    const [vector] = await this.client.embed([{ type: "text", text }], this.index.dimension);
    return this.index.search(vector!, authorizedKbIds, limit);
  }

  close() { this.index.close(); }
}
