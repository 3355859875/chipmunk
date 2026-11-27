import { createRoute } from "@hono/zod-openapi";
import type { KnowledgeBase } from "@chipmunk/sdk";
import { requireAdmin, requireSession, requireUser, requireWriteScope, viewer, viewerOf } from "../auth";
import type { Ctx } from "../context";
import { audit } from "../lib/audit";
import { ApiError, badRequest, conflict, forbidden, notFound } from "../lib/errors";
import { SECURITY, errors, jsonBody, jsonResponse, newRouter, optText, pathParam, validationError, SLUG_RE, z } from "../openapi";
import { DocumentSummary, KbGroupGrant, KbMember, KbRole, KnowledgeBase as KbSchema, Ok } from "../schemas";
import { createDoc, deriveTitle, listDocs } from "../store/docs";
import { getGroup } from "../store/groups";
import {
  canEdit, createKb, deleteKb, getKbFor, listGroupGrants, listKbsFor, listMembers, setGroupGrant, setMember, slugTaken,
  updateKb,
} from "../store/kbs";
import { getUser } from "../store/users";

export const kbs = newRouter();

const TAG = ["Knowledge bases"];
const kbParam = z.object({ ref: pathParam("Knowledge base id or slug").openapi({ example: "handbook" }) });
const Access = z.object({ members: z.array(KbMember), groups: z.array(KbGroupGrant) });

const MAX_DOC_BYTES = 2 * 1024 * 1024;
const TEXT_EXT = /\.(md|markdown|txt)$/i;

export function kbOr404(c: Ctx, ref: string): KnowledgeBase {
  const kb = getKbFor(c.get("deps").db, viewer(c), ref);
  if (!kb) throw notFound("No such knowledge base, or you cannot read it");
  return kb;
}

/** Members and settings are managed on the web, by admins and the knowledge base's managers. */
function managedKb(c: Ctx, ref: string): KnowledgeBase {
  requireSession(c);
  const kb = kbOr404(c, ref);
  if (kb.access !== "manager") throw forbidden("Only this knowledge base's managers can do this");
  return kb;
}

kbs.openapi(createRoute({
  method: "get", path: "/kbs", tags: TAG, security: SECURITY.any,
  summary: "Knowledge bases you can read",
  description: "With your access on each and its document count. A key limited to some knowledge bases sees only those.",
  responses: { 200: jsonResponse(z.object({ kbs: z.array(KbSchema) })), ...errors(401) },
}), (c) => c.json({ kbs: listKbsFor(c.get("deps").db, viewer(c)) }, 200));

kbs.openapi(createRoute({
  method: "post", path: "/kbs", tags: TAG, security: SECURITY.session,
  summary: "Create a knowledge base (admins)",
  request: {
    body: jsonBody(z.object({
      slug: z.string().regex(SLUG_RE).openapi({ description: "Lower-case letters, digits and -; cannot be changed later", example: "handbook" }),
      name: z.string().min(1).max(80),
      description: optText(500),
    })),
  },
  responses: { 201: jsonResponse(z.object({ kb: KbSchema }), "Created"), ...errors(400, 401, 403, 409) },
}), (c) => {
  const p = requireAdmin(c);
  const { db } = c.get("deps");
  const { slug, name, description } = c.req.valid("json");
  if (slugTaken(db, slug)) throw conflict("slug_taken", "That slug is taken");
  const id = createKb(db, { slug, name, description: description ?? "" }, p.user.id);
  audit(c, "kb.created", { kbId: id, target: id, detail: { slug, name } });
  return c.json({ kb: getKbFor(db, viewerOf(p), id)! }, 201);
});

kbs.openapi(createRoute({
  method: "get", path: "/kbs/{ref}", tags: TAG, security: SECURITY.any,
  summary: "One knowledge base",
  request: { params: kbParam },
  responses: { 200: jsonResponse(z.object({ kb: KbSchema })), ...errors(401, 404) },
}), (c) => c.json({ kb: kbOr404(c, c.req.valid("param").ref) }, 200));

kbs.openapi(createRoute({
  method: "patch", path: "/kbs/{ref}", tags: TAG, security: SECURITY.session,
  summary: "Rename or describe a knowledge base (managers)",
  request: { params: kbParam, body: jsonBody(z.object({ name: z.string().min(1).max(80).optional(), description: optText(500) })) },
  responses: { 200: jsonResponse(z.object({ kb: KbSchema })), ...errors(400, 401, 403, 404) },
}), (c) => {
  const kb = managedKb(c, c.req.valid("param").ref);
  const body = c.req.valid("json");
  const patch = { name: body.name, description: body.description === undefined ? undefined : (body.description ?? "") };
  updateKb(c.get("deps").db, kb.id, patch);
  audit(c, "kb.updated", { kbId: kb.id, target: kb.id, detail: { slug: kb.slug, ...patch } });
  return c.json({ kb: kbOr404(c, kb.id) }, 200);
});

kbs.openapi(createRoute({
  method: "delete", path: "/kbs/{ref}", tags: TAG, security: SECURITY.session,
  summary: "Delete a knowledge base and everything in it (admins)",
  request: { params: kbParam },
  responses: { 200: jsonResponse(Ok), ...errors(401, 403, 404) },
}), (c) => {
  requireAdmin(c);
  const kb = kbOr404(c, c.req.valid("param").ref);
  deleteKb(c.get("deps").db, kb.id);
  audit(c, "kb.deleted", { kbId: kb.id, target: kb.id, detail: { slug: kb.slug, name: kb.name } });
  return c.json({ ok: true as const }, 200);
});

/** People and groups with a role here. */
kbs.openapi(createRoute({
  method: "get", path: "/kbs/{ref}/members", tags: TAG, security: SECURITY.session,
  summary: "People and groups with a role here (managers)",
  request: { params: kbParam },
  responses: { 200: jsonResponse(Access), ...errors(401, 403, 404) },
}), (c) => {
  const { db } = c.get("deps");
  const kb = managedKb(c, c.req.valid("param").ref);
  return c.json({ members: listMembers(db, kb.id), groups: listGroupGrants(db, kb.id) }, 200);
});

kbs.openapi(createRoute({
  method: "put", path: "/kbs/{ref}/members", tags: TAG, security: SECURITY.session,
  summary: "Give a person a role here, or take it away (managers)",
  request: { params: kbParam, body: jsonBody(z.object({ userId: z.string().min(1), role: KbRole.nullable().openapi({ description: "null removes the person" }) })) },
  responses: { 200: jsonResponse(Access), ...errors(400, 401, 403, 404) },
}), (c) => {
  const { db } = c.get("deps");
  const kb = managedKb(c, c.req.valid("param").ref);
  const { userId, role } = c.req.valid("json");
  const user = getUser(db, userId);
  if (!user) throw notFound("No such user");
  setMember(db, kb.id, user.id, role);
  audit(c, "kb.member_set", { kbId: kb.id, target: user.id, detail: { slug: kb.slug, username: user.username, role } });
  return c.json({ members: listMembers(db, kb.id), groups: listGroupGrants(db, kb.id) }, 200);
});

kbs.openapi(createRoute({
  method: "put", path: "/kbs/{ref}/groups", tags: TAG, security: SECURITY.session,
  summary: "Give a group a role here, or take it away (managers)",
  request: { params: kbParam, body: jsonBody(z.object({ groupId: z.string().min(1), role: KbRole.nullable().openapi({ description: "null removes the group" }) })) },
  responses: { 200: jsonResponse(Access), ...errors(400, 401, 403, 404) },
}), (c) => {
  const { db } = c.get("deps");
  const kb = managedKb(c, c.req.valid("param").ref);
  const { groupId, role } = c.req.valid("json");
  const group = getGroup(db, groupId);
  if (!group) throw notFound("No such group");
  setGroupGrant(db, kb.id, group.id, role);
  audit(c, "kb.group_set", { kbId: kb.id, target: group.id, detail: { slug: kb.slug, group: group.name, role } });
  return c.json({ members: listMembers(db, kb.id), groups: listGroupGrants(db, kb.id) }, 200);
});

kbs.openapi(createRoute({
  method: "get", path: "/kbs/{ref}/docs", tags: TAG, security: SECURITY.any,
  summary: "Documents in a knowledge base",
  request: { params: kbParam },
  responses: { 200: jsonResponse(z.object({ docs: z.array(DocumentSummary) })), ...errors(401, 404) },
}), (c) => c.json({ docs: listDocs(c.get("deps").db, kbOr404(c, c.req.valid("param").ref).id) }, 200));

const NewDoc = z.object({
  content: z.string().min(1).openapi({ description: "Markdown; [[Title]] links to another note", example: "# 回滚流程\n\n先看 [[发布检查单]]。" }),
  title: optText(200).openapi({ description: "Left out: the first # heading, else the file name, else the first line" }),
  filename: optText(200),
});

/** Add a document: JSON `{ title?, content, filename? }`, or multipart with a .md/.txt `file`. */
kbs.openapi(createRoute({
  method: "post", path: "/kbs/{ref}/docs", tags: TAG, security: SECURITY.any,
  summary: "Add a note (editors, write keys)",
  description: "JSON with Markdown content, or multipart/form-data with a .md, .markdown or .txt `file` (≤ 2 MB).",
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
  responses: { 201: jsonResponse(z.object({ doc: DocumentSummary }), "Created"), ...errors(400, 401, 403, 404, 413) },
}), async (c) => {
  const p = requireUser(c);
  requireWriteScope(p);
  const kb = kbOr404(c, c.req.valid("param").ref);
  if (!canEdit(kb.access)) throw forbidden("You can read this knowledge base but not add to it");

  let content: string, filename: string | null = null, title = "";
  const type = c.req.header("content-type") ?? "";
  if (type.startsWith("multipart/form-data")) {
    const form = await c.req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw badRequest("invalid_field", "file is required");
    if (!TEXT_EXT.test(file.name)) throw badRequest("unsupported_type", "Only .md, .markdown and .txt for now");
    if (file.size > MAX_DOC_BYTES) throw new ApiError(413, "too_large", "Files are limited to 2 MB for now");
    content = await file.text();
    filename = file.name;
    title = typeof form.get("title") === "string" ? String(form.get("title")) : "";
  } else {
    // Without a content type nothing was checked yet.
    const parsed = NewDoc.safeParse(c.req.valid("json"));
    if (!parsed.success) throw validationError(parsed.error);
    const body = parsed.data;
    content = body.content;
    if (new TextEncoder().encode(content).length > MAX_DOC_BYTES) throw new ApiError(413, "too_large", "Documents are limited to 2 MB");
    filename = body.filename || null;
    title = body.title ?? "";
  }
  const doc = createDoc(c.get("deps").db, kb.id, { title: title.trim() || deriveTitle(content, filename), content, filename }, p.user.id);
  audit(c, "doc.created", { kbId: kb.id, target: doc.id, detail: { title: doc.title, bytes: new TextEncoder().encode(content).length } });
  return c.json({ doc }, 201);
});
