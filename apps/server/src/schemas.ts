import { z } from "@hono/zod-openapi";
import type * as Sdk from "@chipmunk/sdk";

/*
 * Response shapes, as zod schemas for the OpenAPI document. The types in
 * @chipmunk/sdk are what the web app and the CLI compile against; the checks
 * at the bottom fail `bun run typecheck` when a schema and its type drift apart.
 */

export const Role = z.enum(["admin", "member"]).openapi("Role");
export const KeyScope = z.enum(["read", "write"]).openapi("KeyScope");
export const KbRole = z.enum(["reader", "editor", "manager"]).openapi("KbRole", {
  description: "reader: read; editor: also add and change documents; manager: also members and settings",
});

const iso = () => z.string().openapi({ format: "date-time", example: "2026-11-28T09:30:00.000Z" });

export const User = z.object({
  id: z.string().openapi({ example: "usr_8Hq2kLm3nP4rS5tV" }),
  username: z.string().openapi({ example: "amy" }),
  displayName: z.string(),
  role: Role,
  createdAt: iso(),
  disabled: z.boolean(),
}).openapi("User");

const KbRef = z.object({ id: z.string(), slug: z.string(), name: z.string() });

export const ApiKeyInfo = z.object({
  id: z.string(),
  name: z.string(),
  preview: z.string().openapi({ description: "First characters of the key, safe to show", example: "sk-chipmunk-Ab3x" }),
  scope: KeyScope,
  kbs: z.array(KbRef).nullable().openapi({ description: "Knowledge bases the key is limited to; null = everything its user can read" }),
  createdAt: iso(),
  lastUsedAt: iso().nullable(),
  expiresAt: iso().nullable().openapi({ description: "null = never expires" }),
  revokedAt: iso().nullable(),
}).openapi("ApiKeyInfo");

export const KnowledgeBase = z.object({
  id: z.string(),
  slug: z.string().openapi({ example: "handbook" }),
  name: z.string(),
  description: z.string(),
  createdAt: iso(),
  docCount: z.number().int(),
  access: KbRole.openapi({ description: "What the caller may do here; admins are always manager" }),
}).openapi("KnowledgeBase");

export const KbMember = z.object({
  userId: z.string(), username: z.string(), displayName: z.string(), role: KbRole,
}).openapi("KbMember");

export const KbGroupGrant = z.object({
  groupId: z.string(), name: z.string(), role: KbRole, memberCount: z.number().int(),
}).openapi("KbGroupGrant");

export const Group = z.object({
  id: z.string(), name: z.string(), description: z.string(), createdAt: iso(), memberCount: z.number().int(),
}).openapi("Group");

export const DirectoryUser = z.object({ id: z.string(), username: z.string(), displayName: z.string() }).openapi("DirectoryUser");

export const DocKind = z.enum(["note", "image"]).openapi("DocKind", {
  description: "note: Markdown text; image: a picture, imported alone or taken out of a document",
});
export const SourceType = z.enum(["markdown", "text", "docx", "pptx", "pdf", "html", "web", "image"]).openapi("SourceType");

export const DocumentSummary = z.object({
  id: z.string().openapi({ example: "doc_4kTq9WmXz2Lp7Rn1" }),
  kbId: z.string(),
  title: z.string(),
  filename: z.string().nullable(),
  createdAt: iso(),
  updatedAt: iso(),
  createdBy: z.string().openapi({ description: "Username of the author; empty once the account is gone" }),
  kind: DocKind,
  parentId: z.string().nullable().openapi({ description: "For an image taken out of a document: that document" }),
  sourceType: SourceType.nullable().openapi({ description: "Where it came from; null for notes written in the app" }),
  sourceUrl: z.string().nullable().openapi({ description: "For a web page import: the page's address" }),
  file: z.object({ mime: z.string(), size: z.number().int() }).nullable()
    .openapi({ description: "The stored original, or the image itself; GET /docs/{id}/file" }),
}).openapi("DocumentSummary");

export const ImportResult = z.object({
  doc: DocumentSummary,
  images: z.array(DocumentSummary).openapi({ description: "One document per picture found, linked from where it stood" }),
  duplicate: z.boolean().openapi({ description: "The same file was already here; nothing new was made and doc is the existing one" }),
}).openapi("ImportResult");

export const DocumentFull = DocumentSummary.extend({
  content: z.string().openapi({ description: "Markdown" }),
  kbSlug: z.string(),
}).openapi("DocumentFull");

export const SearchHit = z.object({
  docId: z.string(),
  kbId: z.string(),
  kbSlug: z.string(),
  title: z.string(),
  snippet: z.string().openapi({ description: "Matched text with the hit wrapped in «»" }),
  score: z.number(),
}).openapi("SearchHit");

export const EmbeddingDimension = z.union([z.literal(64), z.literal(128), z.literal(256), z.literal(512), z.literal(1024), z.literal(2560)]);
export const EmbeddingResult = z.object({
  model: z.string(), revision: z.string(), preprocessing: z.string(), dimension: EmbeddingDimension, vector: z.array(z.number()),
}).openapi("EmbeddingResult");

export const GraphNode = z.object({
  id: z.string(),
  title: z.string(),
  kbId: z.string().nullable(),
  ghost: z.boolean().openapi({ description: "A [[link]] target that has no document yet" }),
  degree: z.number().int(),
  kind: DocKind,
}).openapi("GraphNode");

export const Graph = z.object({
  nodes: z.array(GraphNode),
  links: z.array(z.object({ source: z.string(), target: z.string() })),
}).openapi("Graph");

export const Health = z.object({
  name: z.literal("chipmunk"),
  version: z.string(),
  status: z.enum(["ok", "degraded"]),
  database: z.enum(["ok", "error"]),
  schema: z.number().int().openapi({ description: "Schema version (number of migrations applied)" }),
  startedAt: iso(),
  uptimeS: z.number().int(),
}).openapi("Health");

export const IssuedKey = z.object({
  key: z.string().openapi({ description: "The secret; shown this once only", example: "sk-chipmunk-…" }),
  info: ApiKeyInfo,
  user: User.pick({ id: true, username: true, role: true }),
}).openapi("IssuedKey");

export const DeviceStart = z.object({
  deviceCode: z.string(),
  userCode: z.string().openapi({ example: "BCDF-GHJK" }),
  verificationUri: z.string(),
  verificationUriComplete: z.string(),
  expiresIn: z.number().int(),
  interval: z.number().int(),
}).openapi("DeviceStart");

export const ApiErrorBody = z.object({
  error: z.string().openapi({ description: "Error code, see docs/errors.md", example: "not_found" }),
  message: z.string().optional().openapi({ description: "For people; may change" }),
}).openapi("Error");

export const AuditEntry = z.object({
  id: z.number().int(),
  at: iso(),
  actor: z.object({ id: z.string().nullable(), name: z.string() }).nullable(),
  via: z.enum(["session", "key", "anonymous", "system"]),
  keyId: z.string().nullable(),
  action: z.string().openapi({ example: "agent.search" }),
  kb: z.object({ id: z.string(), name: z.string().nullable() }).nullable(),
  target: z.string().nullable(),
  detail: z.record(z.string(), z.unknown()).nullable(),
  ip: z.string().nullable(),
}).openapi("AuditEntry");

export const Overview = z.object({
  kbs: z.number().int(),
  docs: z.number().int(),
  activeKeys: z.number().int(),
  agentQueries7d: z.number().int(),
  recentDocs: z.array(z.object({ id: z.string(), title: z.string(), updatedAt: iso(), kbSlug: z.string(), kbName: z.string() })),
  admin: z.object({ users: z.number().int(), groups: z.number().int(), recentActivity: z.array(AuditEntry) }).nullable(),
}).openapi("Overview");

export const Ok = z.object({ ok: z.literal(true) }).openapi("Ok");

// ---- schema ⇔ SDK type checks (compile time only) ----

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Check<T extends true> = T;
export type SchemaChecks = [
  Check<Same<z.infer<typeof User>, Sdk.User>>,
  Check<Same<z.infer<typeof ApiKeyInfo>, Sdk.ApiKeyInfo>>,
  Check<Same<z.infer<typeof KnowledgeBase>, Sdk.KnowledgeBase>>,
  Check<Same<z.infer<typeof KbMember>, Sdk.KbMember>>,
  Check<Same<z.infer<typeof KbGroupGrant>, Sdk.KbGroupGrant>>,
  Check<Same<z.infer<typeof Group>, Sdk.Group>>,
  Check<Same<z.infer<typeof DirectoryUser>, Sdk.DirectoryUser>>,
  Check<Same<z.infer<typeof DocumentSummary>, Sdk.DocumentSummary>>,
  Check<Same<z.infer<typeof DocumentFull>, Sdk.DocumentFull>>,
  Check<Same<z.infer<typeof SearchHit>, Sdk.SearchHit>>,
  Check<Same<z.infer<typeof EmbeddingResult>, Sdk.EmbeddingResult>>,
  Check<Same<z.infer<typeof Graph>, Sdk.Graph>>,
  Check<Same<z.infer<typeof Health>, Sdk.Health>>,
  Check<Same<z.infer<typeof IssuedKey>, Sdk.IssuedKey>>,
  Check<Same<z.infer<typeof DeviceStart>, Sdk.DeviceStart>>,
  Check<Same<z.infer<typeof ApiErrorBody>, Sdk.ApiErrorBody>>,
  Check<Same<z.infer<typeof AuditEntry>, Sdk.AuditEntry>>,
  Check<Same<z.infer<typeof Overview>, Sdk.Overview>>,
  Check<Same<z.infer<typeof ImportResult>, Sdk.ImportResult>>,
];
