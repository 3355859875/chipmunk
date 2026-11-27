// Shapes shared by the server, the web app and the CLI.

export type Role = "admin" | "member";
export type KeyScope = "read" | "write";
export type KbRole = "reader" | "editor";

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
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export interface KnowledgeBase {
  id: string;
  slug: string;
  name: string;
  description: string;
  createdAt: string;
  docCount: number;
  /** What the current user may do here; admins are always "editor". */
  access: KbRole;
}

export interface KbMember {
  userId: string;
  username: string;
  role: KbRole;
}

export interface DocumentSummary {
  id: string;
  kbId: string;
  title: string;
  filename: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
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

export interface GraphNode {
  id: string;
  title: string;
  kbId: string | null;
  /** A [[link]] target that has no document yet, drawn faint like Obsidian. */
  ghost: boolean;
  degree: number;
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
