import { createRoute } from "@hono/zod-openapi";
import { requireAdmin, requireSession } from "../auth";
import type { Ctx } from "../context";
import { audit } from "../lib/audit";
import { conflict, notFound } from "../lib/errors";
import { SECURITY, errors, jsonBody, jsonResponse, newRouter, optText, pathParam, z } from "../openapi";
import { DirectoryUser, Group, Ok } from "../schemas";
import {
  createGroup, deleteGroup, directoryUsers, getGroup, groupNameTaken, listGroupMembers, listGroups, setGroupMember,
  updateGroup,
} from "../store/groups";
import { getUser } from "../store/users";

/** Groups (departments) are managed by admins; anyone signed in on the web may see the directory. */
export const groups = newRouter();

const TAG = ["Groups"];
const groupId = z.object({ id: pathParam("Group id") });
const memberParams = z.object({ id: pathParam("Group id"), userId: pathParam("User id") });
const Members = z.object({ members: z.array(DirectoryUser) });

function groupOr404(c: Ctx, id: string) {
  const g = getGroup(c.get("deps").db, id);
  if (!g) throw notFound("No such group");
  return g;
}

/** Names of active users and of groups, for member pickers. Not open to API keys. */
groups.openapi(createRoute({
  method: "get", path: "/directory", tags: TAG, security: SECURITY.session,
  summary: "Names of active users and of groups, for member pickers",
  responses: {
    200: jsonResponse(z.object({
      users: z.array(DirectoryUser),
      groups: z.array(z.object({ id: z.string(), name: z.string(), memberCount: z.number().int() })),
    })),
    ...errors(401, 403),
  },
}), (c) => {
  requireSession(c);
  const { db } = c.get("deps");
  return c.json({ users: directoryUsers(db), groups: listGroups(db).map(({ id, name, memberCount }) => ({ id, name, memberCount })) }, 200);
});

groups.openapi(createRoute({
  method: "get", path: "/groups", tags: TAG, security: SECURITY.session,
  summary: "All groups (admins)",
  responses: { 200: jsonResponse(z.object({ groups: z.array(Group) })), ...errors(401, 403) },
}), (c) => {
  requireAdmin(c);
  return c.json({ groups: listGroups(c.get("deps").db) }, 200);
});

groups.openapi(createRoute({
  method: "post", path: "/groups", tags: TAG, security: SECURITY.session,
  summary: "Create a group (admins)",
  request: { body: jsonBody(z.object({ name: z.string().trim().min(1).max(64), description: optText(500) })) },
  responses: { 201: jsonResponse(z.object({ group: Group }), "Created"), ...errors(400, 401, 403, 409) },
}), (c) => {
  requireAdmin(c);
  const { db } = c.get("deps");
  const { name, description } = c.req.valid("json");
  if (groupNameTaken(db, name)) throw conflict("group_name_taken", "A group with that name exists");
  const group = createGroup(db, { name, description: description ?? "" });
  audit(c, "group.created", { target: group.id, detail: { name } });
  return c.json({ group }, 201);
});

groups.openapi(createRoute({
  method: "patch", path: "/groups/{id}", tags: TAG, security: SECURITY.session,
  summary: "Rename a group or change its description (admins)",
  request: { params: groupId, body: jsonBody(z.object({ name: z.string().trim().min(1).max(64).optional(), description: optText(500) })) },
  responses: { 200: jsonResponse(z.object({ group: Group })), ...errors(400, 401, 403, 404, 409) },
}), (c) => {
  requireAdmin(c);
  const { db } = c.get("deps");
  const g = groupOr404(c, c.req.valid("param").id);
  const body = c.req.valid("json");
  const name = body.name;
  if (name !== undefined && groupNameTaken(db, name, g.id)) throw conflict("group_name_taken", "A group with that name exists");
  const description = body.description === undefined ? undefined : (body.description ?? "");
  const group = updateGroup(db, g.id, { name, description })!;
  audit(c, "group.updated", { target: g.id, detail: { name: group.name, ...(name !== undefined && name !== g.name ? { from: g.name } : {}) } });
  return c.json({ group }, 200);
});

groups.openapi(createRoute({
  method: "delete", path: "/groups/{id}", tags: TAG, security: SECURITY.session,
  summary: "Delete a group (admins)",
  description: "Its roles on knowledge bases go with it.",
  request: { params: groupId },
  responses: { 200: jsonResponse(Ok), ...errors(401, 403, 404) },
}), (c) => {
  requireAdmin(c);
  const g = groupOr404(c, c.req.valid("param").id);
  deleteGroup(c.get("deps").db, g.id);
  audit(c, "group.deleted", { target: g.id, detail: { name: g.name } });
  return c.json({ ok: true as const }, 200);
});

groups.openapi(createRoute({
  method: "get", path: "/groups/{id}/members", tags: TAG, security: SECURITY.session,
  summary: "Members of a group (admins)",
  request: { params: groupId },
  responses: { 200: jsonResponse(Members), ...errors(401, 403, 404) },
}), (c) => {
  requireAdmin(c);
  return c.json({ members: listGroupMembers(c.get("deps").db, groupOr404(c, c.req.valid("param").id).id) }, 200);
});

groups.openapi(createRoute({
  method: "put", path: "/groups/{id}/members/{userId}", tags: TAG, security: SECURITY.session,
  summary: "Add someone to a group (admins)",
  request: { params: memberParams },
  responses: { 200: jsonResponse(Members), ...errors(401, 403, 404) },
}), (c) => {
  requireAdmin(c);
  const { db } = c.get("deps");
  const { id, userId } = c.req.valid("param");
  const g = groupOr404(c, id);
  const user = getUser(db, userId);
  if (!user) throw notFound("No such user");
  if (setGroupMember(db, g.id, user.id, true)) audit(c, "group.member_added", { target: g.id, detail: { group: g.name, username: user.username } });
  return c.json({ members: listGroupMembers(db, g.id) }, 200);
});

groups.openapi(createRoute({
  method: "delete", path: "/groups/{id}/members/{userId}", tags: TAG, security: SECURITY.session,
  summary: "Take someone out of a group (admins)",
  request: { params: memberParams },
  responses: { 200: jsonResponse(Members), ...errors(401, 403, 404) },
}), (c) => {
  requireAdmin(c);
  const { db } = c.get("deps");
  const { id, userId } = c.req.valid("param");
  const g = groupOr404(c, id);
  const user = getUser(db, userId);
  if (setGroupMember(db, g.id, userId, false)) {
    audit(c, "group.member_removed", { target: g.id, detail: { group: g.name, username: user?.username ?? userId } });
  }
  return c.json({ members: listGroupMembers(db, g.id) }, 200);
});
