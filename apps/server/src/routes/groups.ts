import { Hono } from "hono";
import { requireAdmin, requireSession } from "../auth";
import type { AppEnv, Ctx } from "../context";
import { conflict, notFound } from "../lib/errors";
import { jsonBody, str } from "../lib/validate";
import {
  createGroup, deleteGroup, directoryUsers, getGroup, groupNameTaken, listGroupMembers, listGroups, setGroupMember,
  updateGroup,
} from "../store/groups";
import { getUser } from "../store/users";

/** Groups (departments) are managed by admins; anyone signed in on the web may see the directory. */
export const groups = new Hono<AppEnv>();

function groupOr404(c: Ctx, id: string) {
  const g = getGroup(c.get("deps").db, id);
  if (!g) throw notFound("No such group");
  return g;
}

/** Names of active users and of groups, for member pickers. Not open to API keys. */
groups.get("/directory", (c) => {
  requireSession(c);
  const { db } = c.get("deps");
  return c.json({ users: directoryUsers(db), groups: listGroups(db).map(({ id, name, memberCount }) => ({ id, name, memberCount })) });
});

groups.get("/groups", (c) => {
  requireAdmin(c);
  return c.json({ groups: listGroups(c.get("deps").db) });
});

groups.post("/groups", async (c) => {
  requireAdmin(c);
  const { db } = c.get("deps");
  const body = await jsonBody(c.req.raw);
  const name = str(body, "name", { max: 64 }).trim();
  const description = str(body, "description", { optional: true, max: 500 });
  if (groupNameTaken(db, name)) throw conflict("group_name_taken", "A group with that name exists");
  return c.json({ group: createGroup(db, { name, description }) }, 201);
});

groups.patch("/groups/:id", async (c) => {
  requireAdmin(c);
  const { db } = c.get("deps");
  const g = groupOr404(c, c.req.param("id"));
  const body = await jsonBody(c.req.raw);
  const name = body.name === undefined ? undefined : str(body, "name", { max: 64 }).trim();
  if (name !== undefined && groupNameTaken(db, name, g.id)) throw conflict("group_name_taken", "A group with that name exists");
  const description = body.description === undefined ? undefined : str(body, "description", { optional: true, max: 500 });
  return c.json({ group: updateGroup(db, g.id, { name, description }) });
});

groups.delete("/groups/:id", (c) => {
  requireAdmin(c);
  deleteGroup(c.get("deps").db, groupOr404(c, c.req.param("id")).id);
  return c.json({ ok: true });
});

groups.get("/groups/:id/members", (c) => {
  requireAdmin(c);
  return c.json({ members: listGroupMembers(c.get("deps").db, groupOr404(c, c.req.param("id")).id) });
});

groups.put("/groups/:id/members/:userId", (c) => {
  requireAdmin(c);
  const { db } = c.get("deps");
  const g = groupOr404(c, c.req.param("id"));
  const user = getUser(db, c.req.param("userId"));
  if (!user) throw notFound("No such user");
  setGroupMember(db, g.id, user.id, true);
  return c.json({ members: listGroupMembers(db, g.id) });
});

groups.delete("/groups/:id/members/:userId", (c) => {
  requireAdmin(c);
  const { db } = c.get("deps");
  const g = groupOr404(c, c.req.param("id"));
  setGroupMember(db, g.id, c.req.param("userId"), false);
  return c.json({ members: listGroupMembers(db, g.id) });
});
