import type { AuditEntry, KbRole } from "@chipmunk/sdk";
import { t } from "./i18n";

/** People-readable names for audit actions (docs/auth.md「审计日志」). */
export function actionLabel(action: string): string {
  const names: Record<string, string> = {
    "auth.setup": t("Set up the server"),
    "auth.login": t("Signed in"),
    "auth.logout": t("Signed out"),
    "auth.login_failed": t("Sign-in failed"),
    "auth.login_blocked": t("Sign-in blocked"),
    "auth.password_changed": t("Changed password"),
    "user.created": t("Created a user"),
    "user.updated": t("Changed a user"),
    "group.created": t("Created a group"),
    "group.updated": t("Changed a group"),
    "group.deleted": t("Deleted a group"),
    "group.member_added": t("Added to a group"),
    "group.member_removed": t("Removed from a group"),
    "kb.created": t("Created a knowledge base"),
    "kb.updated": t("Changed a knowledge base"),
    "kb.deleted": t("Deleted a knowledge base"),
    "kb.member_set": t("Set a member's role"),
    "kb.group_set": t("Set a group's role"),
    "key.issued": t("Issued an API key"),
    "key.revoked": t("Revoked an API key"),
    "doc.created": t("Added a document"),
    "doc.updated": t("Changed a document"),
    "doc.deleted": t("Deleted a document"),
    "agent.search": t("Agent searched"),
    "agent.read": t("Agent read a document"),
    "embedding.created": t("Created an embedding"),
  };
  return names[action] ?? action;
}

/** One short line from an entry's details. */
export function entrySummary(e: AuditEntry): string {
  const d = e.detail ?? {};
  const s = (k: string) => (d[k] === undefined || d[k] === null ? "" : String(d[k]));
  const role = () => (d.role ? ({ reader: t("Reader"), editor: t("Editor"), manager: t("Manager") } as Record<KbRole, string>)[d.role as KbRole] ?? s("role") : t("removed"));
  const scope = () => (d.scope === "write" ? t("read + write") : t("read only"));
  switch (e.action) {
    case "agent.search": return `“${s("q")}” → ${t("{n} hits", { n: s("hits") })}`;
    case "agent.read": case "doc.created": case "doc.updated": case "doc.deleted": return s("title");
    case "embedding.created": return `${s("modality")} · ${s("dimension")}`;
    case "kb.member_set": return `@${s("username")} → ${role()}`;
    case "kb.group_set": return `${s("group")} → ${role()}`;
    case "group.member_added": case "group.member_removed": return `@${s("username")} · ${s("group")}`;
    case "key.issued": return `${s("name")} · ${scope()}${Array.isArray(d.kbs) ? ` · ${(d.kbs as string[]).join(", ")}` : ""}`;
    case "user.created": case "user.updated": return `@${s("username")}`;
    case "kb.created": case "kb.updated": case "kb.deleted": return s("name") || s("slug");
    case "group.created": case "group.updated": case "group.deleted": return s("name");
    default: return "";
  }
}
