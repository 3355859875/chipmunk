import { createRoute } from "@hono/zod-openapi";
import { requireUser } from "../auth";
import { audit } from "../lib/audit";
import { ApiError, badRequest } from "../lib/errors";
import { SECURITY, errors, jsonBody, jsonResponse, newRouter, z } from "../openapi";
import { EmbeddingError, WEMM_MODEL, WEMM_PREPROCESSING, WEMM_REVISION, WemmClient } from "../retrieval/wemm";
import { EmbeddingDimension as Dimension, EmbeddingResult as Result } from "../schemas";

export const embeddings = newRouter();

const Input = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), text: z.string().min(1).max(20_000) }),
  z.object({ type: z.literal("image"), base64: z.string().min(1).max(13_981_016) }),
]);
const ErrorBody = z.object({ error: z.string(), message: z.string() });

embeddings.openapi(createRoute({
  method: "post", path: "/embeddings", tags: ["Documents"], security: SECURITY.any,
  summary: "Create a WeMM 4B text or image embedding (experimental)",
  description: "Requires CHIPMUNK_WEMM_URL. Computes one vector without indexing or storing the input. One inference at a time per server process.",
  request: { body: jsonBody(z.object({ input: Input, dimension: Dimension.default(2560) })) },
  responses: {
    200: jsonResponse(Result), ...errors(400, 401, 403, 413),
    429: jsonResponse(ErrorBody, "Another embedding request is running"),
    503: jsonResponse(ErrorBody, "Embedding service is disabled or unavailable"),
  },
}), async (c) => {
  requireUser(c);
  const { config } = c.get("deps");
  if (!config.wemmUrl) throw new ApiError(503, "embedding_unavailable", "The WeMM embedding service is not configured");
  const { input, dimension } = c.req.valid("json");
  let value: { type: "text"; text: string } | { type: "image"; bytes: Uint8Array };
  if (input.type === "text") {
    if (!input.text.trim()) throw badRequest("invalid_field", "Text must not be blank");
    value = input;
  } else {
    const bytes = Buffer.from(input.base64, "base64");
    if (!bytes.length || bytes.length > 10 * 1024 * 1024 || bytes.toString("base64") !== input.base64) throw badRequest("invalid_field", "Image must be valid base64 within the size limit");
    value = { type: "image", bytes };
  }
  const deps = c.get("deps");
  if (deps.wemmBusy) throw new ApiError(429, "embedding_busy", "Another embedding request is running");
  deps.wemmBusy = true;
  try {
    const [vector] = await new WemmClient(config.wemmUrl, config.wemmTimeoutMs).embed([value], dimension);
    audit(c, "embedding.created", { detail: { modality: input.type, dimension } });
    return c.json({ model: WEMM_MODEL, revision: WEMM_REVISION, preprocessing: WEMM_PREPROCESSING, dimension, vector: vector! }, 200);
  } catch (e) {
    if (e instanceof EmbeddingError && e.status === 422) throw badRequest("invalid_field", "The input could not be read by the embedding service");
    throw new ApiError(503, "embedding_unavailable", "The WeMM embedding service is unavailable or returned an invalid response");
  } finally {
    deps.wemmBusy = false;
  }
});
