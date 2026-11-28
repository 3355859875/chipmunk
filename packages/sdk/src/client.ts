import type {
  ApiErrorBody, DocumentFull, DocumentSummary, EmbeddingDimension, EmbeddingInput, EmbeddingResult, Graph, Health, ImportResult, KnowledgeBase, SearchHit, User,
} from "./types";

export class ChipmunkError extends Error {
  constructor(public status: number, public code: string, message?: string) {
    super(message ?? code);
  }
}

export interface ClientOptions {
  server: string;
  apiKey?: string;
  fetch?: typeof fetch;
}

/** A small typed client for the HTTP API, authenticated with an API key. */
export class ChipmunkClient {
  readonly server: string;
  private apiKey?: string;
  private doFetch: typeof fetch;

  constructor(opts: ClientOptions) {
    this.server = opts.server.replace(/\/+$/, "");
    this.apiKey = opts.apiKey;
    this.doFetch = opts.fetch ?? fetch;
  }

  async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = { accept: "application/json" };
    if (this.apiKey) headers.authorization = `Bearer ${this.apiKey}`;
    let payload: BodyInit | undefined;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) {
      headers["content-type"] = "application/json";
      payload = JSON.stringify(body);
    }
    const res = await this.doFetch(this.server + path, { method, headers, body: payload });
    const text = await res.text();
    const data = text ? JSON.parse(text) : undefined;
    if (!res.ok) {
      const err = (data ?? {}) as ApiErrorBody;
      throw new ChipmunkError(res.status, err.error ?? "http_error", err.message ?? `HTTP ${res.status}`);
    }
    return data as T;
  }

  health() { return this.request<Health>("GET", "/api/health"); }
  me() { return this.request<{ user: User; via: "session" | "key"; scope: string | null }>("GET", "/api/me"); }
  listKbs() { return this.request<{ kbs: KnowledgeBase[] }>("GET", "/api/kbs").then((r) => r.kbs); }
  listDocs(kb: string) {
    return this.request<{ docs: DocumentSummary[] }>("GET", `/api/kbs/${encodeURIComponent(kb)}/docs`).then((r) => r.docs);
  }
  getDoc(id: string) { return this.request<{ doc: DocumentFull }>("GET", `/api/docs/${encodeURIComponent(id)}`).then((r) => r.doc); }
  addDoc(kb: string, doc: { title?: string; content: string; filename?: string }) {
    return this.request<ImportResult>("POST", `/api/kbs/${encodeURIComponent(kb)}/docs`, doc).then((r) => r.doc);
  }
  /** Uploads a file (Markdown, text, Word, PowerPoint, PDF, HTML or an image); its pictures become image documents. */
  importFile(kb: string, file: Blob, filename: string, opts: { title?: string } = {}) {
    const form = new FormData();
    form.set("file", file, filename);
    if (opts.title) form.set("title", opts.title);
    return this.request<ImportResult>("POST", `/api/kbs/${encodeURIComponent(kb)}/docs`, form);
  }
  /** Fetches a web page on the server and imports it. */
  importUrl(kb: string, url: string, opts: { title?: string } = {}) {
    return this.request<ImportResult>("POST", `/api/kbs/${encodeURIComponent(kb)}/docs/from-url`, { url, ...opts });
  }
  search(q: string, opts: { kb?: string; limit?: number } = {}) {
    const p = new URLSearchParams({ q });
    if (opts.kb) p.set("kb", opts.kb);
    if (opts.limit) p.set("limit", String(opts.limit));
    return this.request<{ hits: SearchHit[] }>("GET", `/api/search?${p}`).then((r) => r.hits);
  }
  embed(input: EmbeddingInput, dimension?: EmbeddingDimension) {
    return this.request<EmbeddingResult>("POST", "/api/embeddings", { input, ...(dimension ? { dimension } : {}) });
  }
  graph(kb?: string) { return this.request<Graph>("GET", `/api/graph${kb ? `?kb=${encodeURIComponent(kb)}` : ""}`); }
  revokeSelf() { return this.request<{ ok: true }>("POST", "/api/keys/self/revoke"); }
}
