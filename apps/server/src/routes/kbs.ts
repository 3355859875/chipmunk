import { Hono } from "hono";
import type { KbRole, KnowledgeBase } from "@chipmunk/sdk";
import { requireAdmin, requireSession, requireUser, requireWriteScope, viewer, viewerOf } from "../auth";
import type { AppEnv, Ctx } from "../context";
import { audit } from "../lib/audit";
import { ApiError, badRequest, conflict, forbidden, notFound } from "../lib/errors";
import { SLUG_RE, asObject, jsonBody, oneOf, str } from "../lib/validate";
import { createDoc, deriveTitle, listDocs } from "../store/docs";
import { getGroup } from "../store/groups";
import {
  RANKS, canEdit, createKb, deleteKb, getKbFor, listGroupGrants, listKbsFor, listMembers, setGroupGrant, setMember,
  slugTaken, updateKb,
} from "../store/kbs";
import { getUser } from "../store/users";

export const kbs = new Hono<AppEnv>();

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

const roleOrNull = (body: Record<string, unknown>) => (body.role === null ? null : oneOf<KbRole>(body, "role", RANKS));

kbs.get("/kbs", (c) => c.json({ kbs: listKbsFor(c.get("deps").db, viewer(c)) }));

kbs.post("/kbs", async (c) => {
  const p = requireAdmin(c);
  const { db } = c.get("deps");
  const body = await jsonBody(c.req.raw);
  const slug = str(body, "slug", { re: SLUG_RE });
  const name = str(body, "name", { max: 80 });
  const description = str(body, "description", { optional: true, max: 500 });
  if (slugTaken(db, slug)) throw conflict("slug_taken", "That slug is taken");
  const id = createKb(db, { slug, name, description }, p.user.id);
  audit(c, "kb.created", { kbId: id, target: id, detail: { slug, name } });
  return c.json({ kb: getKbFor(db, viewerOf(p), id) }, 201);
});

kbs.get("/kbs/:ref", (c) => c.json({ kb: kbOr404(c, c.req.param("ref")) }));

kbs.patch("/kbs/:ref", async (c) => {
  const kb = managedKb(c, c.req.param("ref"));
  const body = await jsonBody(c.req.raw);
  const patch = {
    name: body.name === undefined ? undefined : str(body, "name", { max: 80 }),
    description: body.description === undefined ? undefined : str(body, "description", { optional: true, max: 500 }),
  };
  updateKb(c.get("deps").db, kb.id, patch);
  audit(c, "kb.updated", { kbId: kb.id, target: kb.id, detail: { slug: kb.slug, ...patch } });
  return c.json({ kb: kbOr404(c, kb.id) });
});

kbs.delete("/kbs/:ref", (c) => {
  requireAdmin(c);
  const kb = kbOr404(c, c.req.param("ref"));
  deleteKb(c.get("deps").db, kb.id);
  audit(c, "kb.deleted", { kbId: kb.id, target: kb.id, detail: { slug: kb.slug, name: kb.name } });
  return c.json({ ok: true });
});

/** People and groups with a role here. */
kbs.get("/kbs/:ref/members", (c) => {
  const { db } = c.get("deps");
  const kb = managedKb(c, c.req.param("ref"));
  return c.json({ members: listMembers(db, kb.id), groups: listGroupGrants(db, kb.id) });
});

kbs.put("/kbs/:ref/members", async (c) => {
  const { db } = c.get("deps");
  const kb = managedKb(c, c.req.param("ref"));
  const body = await jsonBody(c.req.raw);
  const user = getUser(db, str(body, "userId"));
  if (!user) throw notFound("No such user");
  const role = roleOrNull(body);
  setMember(db, kb.id, user.id, role);
  audit(c, "kb.member_set", { kbId: kb.id, target: user.id, detail: { slug: kb.slug, username: user.username, role } });
  return c.json({ members: listMembers(db, kb.id), groups: listGroupGrants(db, kb.id) });
});

kbs.put("/kbs/:ref/groups", async (c) => {
  const { db } = c.get("deps");
  const kb = managedKb(c, c.req.param("ref"));
  const body = await jsonBody(c.req.raw);
  const group = getGroup(db, str(body, "groupId"));
  if (!group) throw notFound("No such group");
  const role = roleOrNull(body);
  setGroupGrant(db, kb.id, group.id, role);
  audit(c, "kb.group_set", { kbId: kb.id, target: group.id, detail: { slug: kb.slug, group: group.name, role } });
  return c.json({ members: listMembers(db, kb.id), groups: listGroupGrants(db, kb.id) });
});

kbs.get("/kbs/:ref/docs", (c) => c.json({ docs: listDocs(c.get("deps").db, kbOr404(c, c.req.param("ref")).id) }));

/** Add a document: JSON `{ title?, content, filename? }`, or multipart with a .md/.txt `file`. */
kbs.post("/kbs/:ref/docs", async (c) => {
  const p = requireUser(c);
  requireWriteScope(p);
  const kb = kbOr404(c, c.req.param("ref"));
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
    const body = asObject(await c.req.json().catch(() => null));
    content = str(body, "content");
    if (new TextEncoder().encode(content).length > MAX_DOC_BYTES) throw new ApiError(413, "too_large", "Documents are limited to 2 MB");
    filename = str(body, "filename", { optional: true, max: 200 }) || null;
    title = str(body, "title", { optional: true, max: 200 });
  }
  const doc = createDoc(c.get("deps").db, kb.id, { title: title.trim() || deriveTitle(content, filename), content, filename }, p.user.id);
  audit(c, "doc.created", { kbId: kb.id, target: doc.id, detail: { title: doc.title, bytes: new TextEncoder().encode(content).length } });
  return c.json({ doc }, 201);
});
