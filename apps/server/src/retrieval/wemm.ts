/** Contract shared with services/wemm. This is not a generic OpenAI embeddings API. */
export const WEMM_MODEL = "tencent/WeMM-Embedding-4B";
export const WEMM_REVISION = "41a4fafdd26252ddff05c025413af7e61e26f08e";
export const WEMM_PREPROCESSING = "wemm-transformers-5.2.0-image16-v1";
export const WEMM_DIMENSIONS = [64, 128, 256, 512, 1024, 2560] as const;

export interface EmbeddingSpace { revision: string; preprocessing: string }
export type EmbeddingInput = { type: "text"; text: string } | { type: "image"; bytes: Uint8Array };
export const WEMM_SPACE: EmbeddingSpace = { revision: WEMM_REVISION, preprocessing: WEMM_PREPROCESSING };

export class EmbeddingError extends Error {
  constructor(message: string, readonly status?: number) { super(message); }
}

export class WemmClient {
  private base: URL;
  constructor(url = "http://127.0.0.1:8765/", private timeoutMs = 120_000) {
    this.base = new URL(url);
    if (!['http:', 'https:'].includes(this.base.protocol) || this.base.username || this.base.password || this.base.search || this.base.hash) {
      throw new Error("Invalid embedding service URL");
    }
    if (!this.base.pathname.endsWith("/")) this.base.pathname += "/";
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1) throw new Error("Invalid embedding timeout");
  }

  async embed(inputs: EmbeddingInput[], dimension = 2560): Promise<number[][]> {
    if (!WEMM_DIMENSIONS.some((d) => d === dimension)) throw new EmbeddingError("Unsupported embedding dimension");
    if (!inputs.length || inputs.length > 8) throw new EmbeddingError("Expected one to eight inputs");
    const body = inputs.map((input) => {
      if (input.type === "text") {
        if (!input.text.trim() || [...input.text].length > 20_000) throw new EmbeddingError("Invalid text input");
        return { type: "text", text: input.text };
      }
      if (input.type !== "image" || !input.bytes.length || input.bytes.length > 10 * 1024 * 1024) throw new EmbeddingError("Invalid image input");
      return { type: "image", base64: Buffer.from(input.bytes).toString("base64") };
    });
    let response: Response;
    try {
      response = await fetch(new URL("v1/embeddings", this.base), {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ inputs: body, dimension }), signal: AbortSignal.timeout(this.timeoutMs), redirect: "error",
      });
    } catch {
      throw new EmbeddingError("Embedding service is unavailable or timed out");
    }
    if (!response.ok) throw new EmbeddingError(`Embedding service returned HTTP ${response.status}`, response.status);
    let result: unknown;
    try { result = await response.json(); } catch { throw new EmbeddingError("Invalid embedding response"); }
    if (!result || typeof result !== "object") throw new EmbeddingError("Invalid embedding response");
    const r = result as Record<string, unknown>;
    if (r.model !== WEMM_MODEL || r.revision !== WEMM_REVISION || r.preprocessing !== WEMM_PREPROCESSING || r.dimension !== dimension
      || !Array.isArray(r.vectors) || r.vectors.length !== inputs.length) throw new EmbeddingError("Embedding space or response does not match");
    for (const v of r.vectors) {
      if (!Array.isArray(v) || v.length !== dimension || v.some((x) => typeof x !== "number" || !Number.isFinite(x))) {
        throw new EmbeddingError("Invalid embedding vector");
      }
      const norm = Math.sqrt(v.reduce((sum, x) => sum + x * x, 0));
      if (norm < 0.999 || norm > 1.001) throw new EmbeddingError("Embedding vector is not normalized");
    }
    return r.vectors as number[][];
  }
}
