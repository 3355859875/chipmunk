import { existsSync } from "node:fs";
import { createRoute } from "@hono/zod-openapi";
import { requireUser, requireWriteScope, viewerOf } from "../auth";
import type { Ctx } from "../context";
import { audit } from "../lib/audit";
import { forbidden, notFound } from "../lib/errors";
import { SECURITY, errors, jsonBody, jsonResponse, newRouter, pathParam, z } from "../openapi";
import { DocumentFull, Graph, Ok, SearchHit } from "../schemas";
import { buildGraph, deleteDoc, docFileSha, getDoc, search, updateDoc } from "../store/docs";
import { collectGarbage, filePath, getFile } from "../store/files";
import { canEdit, getKbFor } from "../store/kbs";
import { kbOr404 } from "./kbs";

export const docs = newRouter();

const TAG = ["Documents"];
const docParam = z.object({ id: pathParam("Document id").openapi({ example: "doc_4kTq9WmXz2Lp7Rn1" }) });
const kbQuery = z.string().optional().openapi({ description: "Only this knowledge base (id or slug)" });

function docFor(c: Ctx, id: string, edit = false) {
  const p = requireUser(c);
  const { db } = c.get("deps");
  const doc = getDoc(db, id);
  const kb = doc && getKbFor(db, viewerOf(p), doc.kbId);
  if (!doc || !kb) throw notFound("No such document, or you cannot read it");
  if (edit) {
    requireWriteScope(p);
    if (!canEdit(kb.access)) throw forbidden("You can read this document but not change it");
  }
  return doc;
}

docs.openapi(createRoute({
  method: "get", path: "/docs/{id}", tags: TAG, security: SECURITY.any,
  summary: "A whole document",
  description: "Reads with an API key are recorded in the audit log.",
  request: { params: docParam },
  responses: { 200: jsonResponse(z.object({ doc: DocumentFull })), ...errors(401, 404) },
}), (c) => {
  const doc = docFor(c, c.req.valid("param").id);
  // What agents read is part of the record; people browsing the web are not.
  if (c.get("principal")?.via === "key") audit(c, "agent.read", { kbId: doc.kbId, target: doc.id, detail: { title: doc.title } });
  return c.json({ doc }, 200);
});

docs.openapi(createRoute({
  method: "put", path: "/docs/{id}", tags: TAG, security: SECURITY.any,
  summary: "Change a document's title or content (editors, write keys)",
  request: {
    params: docParam,
    body: jsonBody(z.object({ title: z.string().min(1).max(200).optional(), content: z.string().optional().openapi({ description: "Markdown" }) })),
  },
  responses: { 200: jsonResponse(z.object({ doc: DocumentFull })), ...errors(400, 401, 403, 404) },
}), (c) => {
  const doc = docFor(c, c.req.valid("param").id, true);
  const updated = updateDoc(c.get("deps").db, doc.id, c.req.valid("json"))!;
  audit(c, "doc.updated", { kbId: doc.kbId, target: doc.id, detail: { title: updated.title } });
  return c.json({ doc: updated }, 200);
});

docs.openapi(createRoute({
  method: "delete", path: "/docs/{id}", tags: TAG, security: SECURITY.any,
  summary: "Delete a document (editors, write keys)",
  description: "Images taken out of it are deleted with it; stored files nothing points at any more are removed.",
  request: { params: docParam },
  responses: { 200: jsonResponse(Ok), ...errors(401, 403, 404) },
}), (c) => {
  const doc = docFor(c, c.req.valid("param").id, true);
  const { db, config } = c.get("deps");
  deleteDoc(db, doc.id); // the images taken out of it go too
  collectGarbage(db, config.dataDir);
  audit(c, "doc.deleted", { kbId: doc.kbId, target: doc.id, detail: { title: doc.title } });
  return c.json({ ok: true as const }, 200);
});

docs.openapi(createRoute({
  method: "get", path: "/search", tags: TAG, security: SECURITY.any,
  summary: "Full-text search over what you can read",
  description: "Chinese works without a word segmenter: 3+ characters use a trigram index, shorter queries a substring scan. "
    + "Every whitespace-separated term must appear. Searches with an API key are recorded in the audit log.",
  request: {
    query: z.object({
      q: z.string().optional().openapi({ description: "Query, at most 200 characters", example: "回滚" }),
      kb: kbQuery,
      limit: z.string().optional().openapi({ description: "1–50, default 10" }),
    }),
  },
  responses: { 200: jsonResponse(z.object({ hits: z.array(SearchHit) })), ...errors(401, 404) },
}), (c) => {
  const p = requireUser(c);
  const query = c.req.valid("query");
  const q = (query.q ?? "").slice(0, 200);
  const kbId = query.kb ? kbOr404(c, query.kb).id : undefined;
  const limit = Math.min(50, Math.max(1, Number(query.limit) || 10));
  const hits = search(c.get("deps").db, viewerOf(p), q, { kbId, limit });
  if (p.via === "key") audit(c, "agent.search", { kbId: kbId ?? null, detail: { q, hits: hits.length } });
  return c.json({ hits }, 200);
});

docs.openapi(createRoute({
  method: "get", path: "/graph", tags: TAG, security: SECURITY.any,
  summary: "The note graph",
  description: "A node per readable document, an edge per link between them, and a ghost node per [[link]] to a missing note.",
  request: { query: z.object({ kb: kbQuery }) },
  responses: { 200: jsonResponse(Graph), ...errors(401, 404) },
}), (c) => {
  const p = requireUser(c);
  const kbRef = c.req.valid("query").kb;
  const kbId = kbRef ? kbOr404(c, kbRef).id : undefined;
  return c.json(buildGraph(c.get("deps").db, viewerOf(p), kbId), 200);
});

docs.openapi(createRoute({
  method: "get", path: "/docs/{id}/file", tags: TAG, security: SECURITY.any,
  summary: "The stored file behind a document",
  description: "The original an import was made from, or the picture of an image document. "
    + "Pictures are shown inline, other files download.",
  request: { params: docParam },
  responses: { 200: { description: "The file", content: { "application/octet-stream": { schema: z.string().openapi({ format: "binary" }) } } }, ...errors(401, 404) },
}), (c) => {
  const doc = docFor(c, c.req.valid("param").id);
  const { db, config } = c.get("deps");
  const sha = docFileSha(db, doc.id);
  const file = sha ? getFile(db, sha) : null;
  if (!sha || !file || !existsSync(filePath(config.dataDir, sha))) throw notFound("This document has no stored file");
  const inline = file.mime.startsWith("image/");
  const name = doc.filename ?? `${doc.title}.${file.mime.split("/")[1] ?? "bin"}`;
  if (c.get("principal")?.via === "key") audit(c, "agent.read", { kbId: doc.kbId, target: doc.id, detail: { title: doc.title, file: true } });
  return new Response(Bun.file(filePath(config.dataDir, sha)), {
    headers: {
      "content-type": file.mime,
      "content-length": String(file.size),
      "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(name)}`,
      // Same bytes for ever under this document; but access can be taken away, so only the browser keeps it.
      "cache-control": "private, max-age=86400",
      // The strict content-security-policy and nosniff come from app.ts.
    },
  });
});
