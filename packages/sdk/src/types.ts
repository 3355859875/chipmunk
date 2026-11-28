// Shapes shared by the server, the web app and the CLI.

export type Role = "admin" | "member";
export type KeyScope = "read" | "write";
/** reader: read; editor: also add and change documents; manager: also members and settings. */
export type KbRole = "reader" | "editor" | "manager";

export interface User {
  id: string;
  username: string;
  displayName: string;
  role: Role;
  createdAt: string;
  disabled: boolean;
}

export interface ApiKeyInfo {
  id: string;
  name: string;
  /** First characters of the key, safe to show (e.g. "sk-chipmunk-Ab3x"). */
  preview: string;
  scope: KeyScope;
  /** The knowledge bases this key is limited to; null = everything its user can read. */
  kbs: { id: string; slug: string; name: string }[] | null;
  createdAt: string;
  lastUsedAt: string | null;
  /** null = never expires */
  expiresAt: string | null;
  revokedAt: string | null;
}

export interface KnowledgeBase {
  id: string;
  slug: string;
  name: string;
  description: string;
  createdAt: string;
  docCount: number;
  /** What the current user may do here; admins are always "manager". */
  access: KbRole;
}

export interface KbMember {
  userId: string;
  username: string;
  displayName: string;
  role: KbRole;
}

/** A group (department) given a role on a knowledge base. */
export interface KbGroupGrant {
  groupId: string;
  name: string;
  role: KbRole;
  memberCount: number;
}

export interface Group {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  memberCount: number;
}

/** What anyone signed in may see of other users, for member pickers. */
export interface DirectoryUser {
  id: string;
  username: string;
  displayName: string;
}

/** note: Markdown text; image: a picture, imported alone or taken out of a document. */
export type DocKind = "note" | "image";
/** Where a document came from; null for notes written in the app. */
export type SourceType = "markdown" | "text" | "docx" | "pptx" | "pdf" | "html" | "web" | "image";

export interface DocumentSummary {
  id: string;
  kbId: string;
  title: string;
  filename: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  kind: DocKind;
  /** For an image taken out of a document: that document. */
  parentId: string | null;
  sourceType: SourceType | null;
  /** For a web page import: the page's address. */
  sourceUrl: string | null;
  /** The stored original (or the image itself); download it from /api/docs/:id/file. */
  file: { mime: string; size: number } | null;
}

/** What importing a file or a web page made. */
export interface ImportResult {
  doc: DocumentSummary;
  /** One document per picture found, linked from where it stood. */
  images: DocumentSummary[];
  /** The same file was already in this knowledge base; nothing new was made and doc is the existing one. */
  duplicate: boolean;
}

export interface DocumentFull extends DocumentSummary {
  content: string;
  kbSlug: string;
}

export interface SearchHit {
  docId: string;
  kbId: string;
  kbSlug: string;
  title: string;
  /** Matched text with the hit wrapped in «» */
  snippet: string;
  score: number;
}

export type EmbeddingDimension = 64 | 128 | 256 | 512 | 1024 | 2560;
export type EmbeddingInput = { type: "text"; text: string } | { type: "image"; base64: string };
export interface EmbeddingResult {
  model: string;
  revision: string;
  preprocessing: string;
  dimension: EmbeddingDimension;
  vector: number[];
}

export interface GraphNode {
  id: string;
  title: string;
  kbId: string | null;
  /** A [[link]] target that has no document yet, drawn faint like Obsidian. */
  ghost: boolean;
  degree: number;
  kind: DocKind;
}

export interface GraphLink {
  source: string;
  target: string;
}

export interface Graph {
  nodes: GraphNode[];
  links: GraphLink[];
}

export interface Health {
  name: "chipmunk";
  version: string;
  status: "ok" | "degraded";
  database: "ok" | "error";
  /** Schema version (number of migrations applied) */
  schema: number;
  startedAt: string;
  uptimeS: number;
}

/** Returned once, when a key is created; the secret is never shown again. */
export interface IssuedKey {
  key: string;
  info: ApiKeyInfo;
  user: Pick<User, "id" | "username" | "role">;
}

export interface DeviceStart {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  verificationUriComplete: string;
  expiresIn: number;
  interval: number;
}

export interface ApiErrorBody {
  error: string;
  message?: string;
}

/** One line of the audit log. */
export interface AuditEntry {
  id: number;
  at: string;
  /** null for anonymous calls; id is null for a failed sign-in with an unknown name. */
  actor: { id: string | null; name: string } | null;
  via: "session" | "key" | "anonymous" | "system";
  keyId: string | null;
  /** e.g. "auth.login", "kb.member_set", "doc.created", "agent.search" */
  action: string;
  /** name is null once the knowledge base is deleted */
  kb: { id: string; name: string | null } | null;
  target: string | null;
  detail: Record<string, unknown> | null;
  ip: string | null;
}

/** The overview page: counts within what the signed-in user can see. */
export interface Overview {
  kbs: number;
  docs: number;
  /** The user's own live keys */
  activeKeys: number;
  /** Agent searches in the last 7 days: everyone's for admins, else with the user's own keys */
  agentQueries7d: number;
  recentDocs: { id: string; title: string; updatedAt: string; kbSlug: string; kbName: string }[];
  admin: { users: number; groups: number; recentActivity: AuditEntry[] } | null;
}
