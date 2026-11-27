import { Hono } from "hono";
import { requireUser, requireWriteScope, viewerOf } from "../auth";
import type { AppEnv, Ctx } from "../context";
import { forbidden, notFound } from "../lib/errors";
import { jsonBody, str } from "../lib/validate";
import { buildGraph, deleteDoc, getDoc, search, updateDoc } from "../store/docs";
import { canEdit, getKbFor } from "../store/kbs";
import { kbOr404 } from "./kbs";

export const docs = new Hono<AppEnv>();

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

docs.get("/docs/:id", (c) => c.json({ doc: docFor(c, c.req.param("id")) }));

docs.put("/docs/:id", async (c) => {
  const doc = docFor(c, c.req.param("id"), true);
  const body = await jsonBody(c.req.raw);
  const updated = updateDoc(c.get("deps").db, doc.id, {
    title: body.title === undefined ? undefined : str(body, "title", { max: 200 }),
    content: body.content === undefined ? undefined : str(body, "content", { optional: true }),
  });
  return c.json({ doc: updated });
});

docs.delete("/docs/:id", (c) => {
  const doc = docFor(c, c.req.param("id"), true);
  deleteDoc(c.get("deps").db, doc.id);
  return c.json({ ok: true });
});

docs.get("/search", (c) => {
  const p = requireUser(c);
  const q = c.req.query("q") ?? "";
  const kbRef = c.req.query("kb");
  const kbId = kbRef ? kbOr404(c, kbRef).id : undefined;
  const limit = Math.min(50, Math.max(1, Number(c.req.query("limit")) || 10));
  return c.json({ hits: search(c.get("deps").db, viewerOf(p), q.slice(0, 200), { kbId, limit }) });
});

docs.get("/graph", (c) => {
  const p = requireUser(c);
  const kbRef = c.req.query("kb");
  const kbId = kbRef ? kbOr404(c, kbRef).id : undefined;
  return c.json(buildGraph(c.get("deps").db, viewerOf(p), kbId));
});
