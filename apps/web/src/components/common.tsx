import type { KbRole } from "@chipmunk/sdk";
import { Alert, App, Card, Empty, Flex, Skeleton, Tag, Typography } from "antd";
import type { ReactNode } from "react";
import { errorText } from "../errors";
import { t } from "../i18n";
import { usePrefs } from "../prefs";
import { CHIPMUNK_URL } from "./Chipmunk";
import { Hop } from "./Hop";

/** Title, one line of explanation and the page's actions, the same on every page. */
export function PageHeader({ title, sub, extra, crumbs }: { title: ReactNode; sub?: ReactNode; extra?: ReactNode; crumbs?: ReactNode }) {
  return (
    <div style={{ marginBottom: 20 }}>
      {crumbs && <div style={{ marginBottom: 8 }}>{crumbs}</div>}
      <Flex justify="space-between" align="flex-start" gap={16} wrap>
        <div style={{ minWidth: 0 }}>
          <Typography.Title level={4} style={{ margin: 0 }}>{title}</Typography.Title>
          {sub && <Typography.Text type="secondary">{sub}</Typography.Text>}
        </div>
        {extra && <Flex gap={8} wrap>{extra}</Flex>}
      </Flex>
    </div>
  );
}

/** Content once loaded; a skeleton until then (or the hopping chipmunk, when turned on in settings). */
export function Loading({ ready, rows = 4, children }: { ready: boolean; rows?: number; children: ReactNode }) {
  const { hop } = usePrefs();
  if (hop) return <Hop ready={ready}>{children}</Hop>;
  return ready ? <>{children}</> : <Card><Skeleton active paragraph={{ rows }} /></Card>;
}

export function ErrorAlert({ error }: { error: unknown }) {
  if (!error) return null;
  return <Alert type="error" showIcon title={errorText(error)} style={{ marginBottom: 16 }} />;
}

/** An empty state with the chipmunk. */
export function ChipmunkEmpty({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <Empty
      image={<img src={CHIPMUNK_URL} alt="" style={{ width: 88, height: 88 }} draggable={false} />}
      styles={{ image: { height: 92 } }}
      description={<><Typography.Text strong>{title}</Typography.Text>{children && <div style={{ marginTop: 6 }}><Typography.Text type="secondary">{children}</Typography.Text></div>}</>}
    />
  );
}

export const ROLE_COLOR: Record<KbRole, string> = { manager: "volcano", editor: "blue", reader: "default" };
export const roleName = (r: KbRole) => ({ manager: t("Manager"), editor: t("Editor"), reader: t("Reader") })[r];
export const RoleTag = ({ role }: { role: KbRole }) => <Tag color={ROLE_COLOR[role]}>{roleName(role)}</Tag>;
export const roleOptions = () => (["reader", "editor", "manager"] as KbRole[]).map((r) => ({ value: r, label: roleName(r) }));

/** «hit» marks from the server → <mark>, without touching HTML. */
export function Snippet({ text }: { text: string }) {
  const parts = text.replace(/\s+/g, " ").split(/(«[^»]*»)/g);
  return <>{parts.map((p, i) => (p.startsWith("«") && p.endsWith("»") ? <mark key={i}>{p.slice(1, -1)}</mark> : p))}</>;
}

/** "3 min ago", "2 h ago", or a date. */
export function when(iso: string | null): string {
  if (!iso) return t("never");
  const d = new Date(iso), s = (Date.now() - d.getTime()) / 1000;
  if (s < 0) return d.toLocaleDateString();
  if (s < 60) return t("just now");
  if (s < 3600) return t("{n} min ago", { n: Math.floor(s / 60) });
  if (s < 86400) return t("{n} h ago", { n: Math.floor(s / 3600) });
  return d.toLocaleDateString();
}

export const dateTime = (iso: string) => new Date(iso).toLocaleString();

/** antd's message and modal, themed. */
export function useUi() {
  const { message, modal } = App.useApp();
  return {
    ok: (text: string) => void message.success(text),
    fail: (e: unknown) => void message.error(errorText(e)),
    modal,
  };
}
