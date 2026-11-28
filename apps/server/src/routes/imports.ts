import { createRoute } from "@hono/zod-openapi";
import type { ImportResult } from "@chipmunk/sdk";
import { requireUser, requireWriteScope } from "../auth";
import type { Ctx } from "../context";
import { ExtractError, IMPORT_EXTENSIONS, IMPORT_TYPES, extensionOf, extractFile, refusalHint } from "../ingest";
import { FetchFailed, FetchRefused } from "../ingest/fetch";
import { type ImportSource, saveImport } from "../ingest/importer";
import type { Extracted } from "../ingest/types";
import { extractWebPage } from "../ingest/web";
import { audit } from "../lib/audit";
import { ApiError, badRequest, forbidden } from "../lib/errors";
import { SECURITY, errors, jsonBody, jsonResponse, newRouter, optText, validationError, z } from "../openapi";
import { ImportResult as ImportResultSchema } from "../schemas";
import { createDoc, deriveTitle } from "../store/docs";
import { canEdit } from "../store/kbs";
import { kbOr404, kbParam } from "./kbs";

/*
 * Adding documents: a note written as Markdown, a file (Markdown, text,
 * Word, PowerPoint, PDF, HTML, an image), or a web page by URL. Files and
 * pages are turned into Markdown; their pictures become image documents
 * linked from where they stood (see ingest/importer.ts).
 */
export const imports = newRouter();

const TAG = ["Knowledge bases"];
/** Markdown and text sent as such stay small; other files may be bigger (CHIPMUNK_MAX_UPLOAD_MB). */
const MAX_TEXT_BYTES = 2 * 1024 * 1024;

const NewDoc = z.object({
  content: z.string().min(1).openapi({ description: "Markdown; [[Title]] links to another note", example: "# 回滚流程\n\n先看 [[发布检查单]]。" }),
  title: optText(200).openapi({ description: "Left out: the first # heading, else the file name, else the first line" }),
  filename: optText(200),
});

function writableKb(c: Ctx, ref: string) {
  const p = requireUser(c);
  requireWriteScope(p);
  const kb = kbOr404(c, ref);
  if (!canEdit(kb.access)) throw forbidden("You can read this knowledge base but not add to it");
  return { p, kb };
}

/** Extraction and fetching fail in their own ways; give each its error code. */
async function guarded<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (e) {
    if (e instanceof ExtractError) throw new ApiError(422, "extract_failed", e.message);
    if (e instanceof FetchRefused) throw badRequest("url_not_allowed", e.message);
    if (e instanceof FetchFailed) throw new ApiError(502, "fetch_failed", e.message);
    throw e;
  }
}

function finish(c: Ctx, kbId: string, r: ImportResult, src: ImportSource) {
  if (!r.duplicate) {
    audit(c, "doc.created", {
      kbId, target: r.doc.id,
      detail: { title: r.doc.title, source: src.type, ...(src.url ? { url: src.url } : {}), ...(r.images.length ? { images: r.images.length } : {}) },
    });
  }
  return c.json(r, r.duplicate ? 200 : 201);
}

const created = {
  201: jsonResponse(ImportResultSchema, "Created"),
  200: jsonResponse(ImportResultSchema, "The same file is already here (duplicate: true); nothing new was made"),
};

imports.openapi(createRoute({
  method: "post", path: "/kbs/{ref}/docs", tags: TAG, security: SECURITY.any,
  summary: "Add a note or import a file (editors, write keys)",
  description: "JSON with Markdown content, or multipart/form-data with a `file`: "
    + `${IMPORT_EXTENSIONS.map((e) => "." + e).join(" ")}. Markdown and text up to 2 MB; other files up to CHIPMUNK_MAX_UPLOAD_MB (default 50). `
    + "Word, PowerPoint, PDF and HTML are turned into Markdown; each picture in them becomes an image document, "
    + "and its place in the text becomes a link to it. The same file twice in one knowledge base is imported once.",
  request: {
    params: kbParam,
    body: {
      required: false,
      content: {
        "application/json": { schema: NewDoc },
        "multipart/form-data": {
          schema: z.object({
            file: z.any().openapi({ type: "string", format: "binary" }),
            title: z.string().max(200).optional(),
          }),
        },
      },
    },
  },
  responses: { ...created, ...errors(400, 401, 403, 404, 413), 422: jsonResponse(z.object({ error: z.literal("extract_failed"), message: z.string() }), "The file could not be read (damaged, encrypted, or not what its name says)") },
}), async (c) => {
  const { p, kb } = writableKb(c, c.req.valid("param").ref);
  const { db, config } = c.get("deps");
  const type = c.req.header("content-type") ?? "";

  if (!type.startsWith("multipart/form-data")) {
    // A note written as Markdown. Without a content type nothing was checked yet.
    const parsed = NewDoc.safeParse(c.req.valid("json"));
    if (!parsed.success) throw validationError(parsed.error);
    const body = parsed.data;
    if (new TextEncoder().encode(body.content).length > MAX_TEXT_BYTES) throw new ApiError(413, "too_large", "Documents are limited to 2 MB");
    const filename = body.filename || null;
    const doc = createDoc(db, kb.id, { title: body.title?.trim() || deriveTitle(body.content, filename), content: body.content, filename }, p.user.id);
    audit(c, "doc.created", { kbId: kb.id, target: doc.id, detail: { title: doc.title, bytes: new TextEncoder().encode(body.content).length } });
    return c.json({ doc, images: [], duplicate: false }, 201);
  }

  const form = await c.req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw badRequest("invalid_field", "file is required");
  const ext = extensionOf(file.name);
  const kind = IMPORT_TYPES[ext];
  if (!kind) throw badRequest("unsupported_type", refusalHint(ext));
  const textual = kind.source === "markdown" || kind.source === "text";
  const limit = textual ? MAX_TEXT_BYTES : config.maxUploadBytes;
  if (file.size > limit) throw new ApiError(413, "too_large", `Files of this type are limited to ${Math.round(limit / 1024 / 1024)} MB`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const title = typeof form.get("title") === "string" ? String(form.get("title")).trim().slice(0, 200) : "";
  const src: ImportSource = {
    type: kind.source, filename: file.name.slice(0, 200), url: null, title,
    // Markdown and text are their own original; keeping a copy would only add a file to download.
    original: textual ? null : { bytes, mime: kind.mime },
  };
  const extracted: Extracted = await guarded(() => extractFile(kind.source, bytes));
  return finish(c, kb.id, await guarded(async () => saveImport(db, config.dataDir, kb.id, p.user.id, extracted, src)), src);
});

imports.openapi(createRoute({
  method: "post", path: "/kbs/{ref}/docs/from-url", tags: TAG, security: SECURITY.any,
  summary: "Import a web page (editors, write keys)",
  description: "Fetches one page, keeps its main content as Markdown and its pictures as image documents, and records the address. "
    + "Only http(s); private, loopback, link-local and reserved addresses are refused unless the server sets CHIPMUNK_IMPORT_PRIVATE_URLS=true. "
    + "Every redirect and image is checked; connections use the checked DNS addresses.",
  request: {
    params: kbParam,
    body: jsonBody(z.object({
      url: z.string().min(1).max(2000).openapi({ example: "https://example.com/handbook/rollback" }),
      title: optText(200),
    })),
  },
  responses: {
    ...created, ...errors(400, 401, 403, 404, 413),
    422: jsonResponse(z.object({ error: z.literal("extract_failed"), message: z.string() }), "The address did not give a readable web page"),
    502: jsonResponse(z.object({ error: z.literal("fetch_failed"), message: z.string() }), "The page could not be fetched"),
  },
}), async (c) => {
  const { p, kb } = writableKb(c, c.req.valid("param").ref);
  const { db, config } = c.get("deps");
  const body = c.req.valid("json");
  const page = await guarded(() => extractWebPage(body.url.trim(), { allowPrivate: config.importPrivateUrls, maxBytes: config.maxUploadBytes }));
  const src: ImportSource = {
    type: "web", filename: null, url: page.finalUrl, title: body.title?.trim() ?? "",
    original: { bytes: page.html, mime: "text/html" },
  };
  return finish(c, kb.id, await guarded(async () => saveImport(db, config.dataDir, kb.id, p.user.id, page, src)), src);
});
