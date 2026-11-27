import { Hono } from "hono";
import type { KbRole } from "@chipmunk/sdk";
import { requireAdmin, requireUser, requireWriteScope } from "../auth";
import type { AppEnv, Ctx } from "../context";
import { ApiError, badRequest, conflict, forbidden, notFound } from "../lib/errors";
import { SLUG_RE, asObject, jsonBody, oneOf, str } from "../lib/validate";
import { createDoc, deriveTitle, listDocs } from "../store/docs";
import { createKb, deleteKb, getKbFor, listKbsFor, listMembers, setMember, slugTaken, updateKb } from "../store/kbs";
import { getUser } from "../store/users";

export const kbs = new Hono<AppEnv>();

const MAX_DOC_BYTES = 2 * 1024 * 1024;
const TEXT_EXT = /\.(md|markdown|txt)$/i;

export function kbOr404(c: Ctx, ref: string) {
  const kb = getKbFor(c.get("deps").db, requireUser(c).user, ref);
  if (!kb) throw notFound("No such knowledge base, or you cannot read it");
  return kb;
}

kbs.get("/kbs", (c) => {
  const p = requireUser(c);
  return c.json({ kbs: listKbsFor(c.get("deps").db, p.user) });
});

kbs.post("/kbs", async (c) => {
  const p = requireAdmin(c);
  const { db } = c.get("deps");
  const body = await jsonBody(c.req.raw);
  const slug = str(body, "slug", { re: SLUG_RE });
  const name = str(body, "name", { max: 80 });
  const description = str(body, "description", { optional: true, max: 500 });
  if (slugTaken(db, slug)) throw conflict("slug_taken", "That slug is taken");
  const id = createKb(db, { slug, name, description }, p.user.id);
  return c.json({ kb: getKbFor(db, p.user, id) }, 201);
});

kbs.get("/kbs/:ref", (c) => c.json({ kb: kbOr404(c, c.req.param("ref")) }));

kbs.patch("/kbs/:ref", async (c) => {
  const p = requireAdmin(c);
  const kb = kbOr404(c, c.req.param("ref"));
  const body = await jsonBody(c.req.raw);
  updateKb(c.get("deps").db, kb.id, {
    name: body.name === undefined ? undefined : str(body, "name", { max: 80 }),
    description: body.description === undefined ? undefined : str(body, "description", { optional: true, max: 500 }),
  });
  return c.json({ kb: getKbFor(c.get("deps").db, p.user, kb.id) });
});

kbs.delete("/kbs/:ref", (c) => {
  requireAdmin(c);
  deleteKb(c.get("deps").db, kbOr404(c, c.req.param("ref")).id);
  return c.json({ ok: true });
});

kbs.get("/kbs/:ref/members", (c) => {
  requireAdmin(c);
  return c.json({ members: listMembers(c.get("deps").db, kbOr404(c, c.req.param("ref")).id) });
});

kbs.put("/kbs/:ref/members", async (c) => {
  requireAdmin(c);
  const { db } = c.get("deps");
  const kb = kbOr404(c, c.req.param("ref"));
  const body = await jsonBody(c.req.raw);
  const user = getUser(db, str(body, "userId"));
  if (!user) throw notFound("No such user");
  const role = body.role === null ? null : oneOf<KbRole>(body, "role", ["reader", "editor"]);
  setMember(db, kb.id, user.id, role);
  return c.json({ members: listMembers(db, kb.id) });
});

kbs.get("/kbs/:ref/docs", (c) => c.json({ docs: listDocs(c.get("deps").db, kbOr404(c, c.req.param("ref")).id) }));

/** Add a document: JSON `{ title?, content, filename? }`, or multipart with a .md/.txt `file`. */
kbs.post("/kbs/:ref/docs", async (c) => {
  const p = requireUser(c);
  requireWriteScope(p);
  const kb = kbOr404(c, c.req.param("ref"));
  if (kb.access !== "editor") throw forbidden("You can read this knowledge base but not add to it");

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
  return c.json({ doc }, 201);
});
