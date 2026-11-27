import type { KnowledgeBase } from "@chipmunk/sdk";
import {
  ApiOutlined, AuditOutlined, BookOutlined, DashboardOutlined, DeploymentUnitOutlined, FileTextOutlined, LogoutOutlined, MoonOutlined,
  SearchOutlined, SettingOutlined, SunOutlined, TeamOutlined, ToolOutlined, UserOutlined,
} from "@ant-design/icons";
import { Avatar, Button, Dropdown, Flex, Input, Layout, Menu, Segmented, Select, Tag, Tooltip, Typography } from "antd";
import type { MenuProps } from "antd";
import { type ReactNode, useState } from "react";
import { get } from "../api";
import { useLoad } from "../hooks";
import { t } from "../i18n";
import { setPrefs, usePrefs } from "../prefs";
import { navigate, useLocation } from "../router";
import { useSession } from "../session";
import { useDark } from "../theme";
import { CHIPMUNK_URL } from "./Chipmunk";

const { Sider, Header, Content } = Layout;

/** Which menu item a path belongs to. */
function section(path: string): string {
  if (path === "/") return "/";
  if (path.startsWith("/kb") || path.startsWith("/doc/") || path.startsWith("/note/")) return "/kbs";
  for (const p of ["/search", "/graph", "/agents", "/docs/api", "/admin/members", "/admin/audit", "/admin/system", "/settings"]) {
    if (path.startsWith(p)) return p;
  }
  return "";
}

export function Brand({ collapsed }: { collapsed?: boolean }) {
  return (
    <Flex align="center" gap={10} style={{ height: 56, padding: collapsed ? "0 22px" : "0 20px", overflow: "hidden", whiteSpace: "nowrap" }}>
      <img src={CHIPMUNK_URL} alt="" style={{ width: 30, height: 30, flex: "none" }} draggable={false} />
      {!collapsed && <Typography.Text strong style={{ fontSize: 15 }}>{t("Chipmunk")}</Typography.Text>}
    </Flex>
  );
}

/** 中 / EN and light / dark, on every page including sign-in. */
export function PrefSwitches() {
  const { lang } = usePrefs();
  const dark = useDark();
  return (
    <Flex gap={8} align="center">
      <Segmented size="small" value={lang} onChange={(v) => setPrefs({ lang: v as "zh" | "en" })}
        options={[{ value: "zh", label: "中" }, { value: "en", label: "EN" }]} />
      <Tooltip title={t("Theme")}>
        <Button type="text" icon={dark ? <SunOutlined /> : <MoonOutlined />} aria-label={t("Theme")}
          onClick={() => setPrefs({ theme: dark ? "light" : "dark" })} />
      </Tooltip>
    </Flex>
  );
}

/** The admin console frame: menu on the left, search and account on top. */
export function AppShell({ children, bleed }: { children: ReactNode; bleed?: boolean }) {
  const { user, logout } = useSession();
  const { path } = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [q, setQ] = useState("");
  const admin = user!.role === "admin";
  const kbs = useLoad(() => get<{ kbs: KnowledgeBase[] }>("/kbs").then((r) => r.kbs), []);
  const kbSlug = path.match(/^\/kb\/([^/]+)/)?.[1];

  const items: MenuProps["items"] = [
    { key: "/", icon: <DashboardOutlined />, label: t("Overview") },
    { key: "/kbs", icon: <BookOutlined />, label: t("Knowledge bases") },
    { key: "/search", icon: <SearchOutlined />, label: t("Search") },
    { key: "/graph", icon: <DeploymentUnitOutlined />, label: t("Graph") },
    { key: "/agents", icon: <ApiOutlined />, label: t("Agent access") },
    { key: "/docs/api", icon: <FileTextOutlined />, label: t("API reference") },
    ...(admin
      ? [{
          type: "group" as const, key: "admin", label: collapsed ? null : t("Administration"),
          children: [
            { key: "/admin/members", icon: <TeamOutlined />, label: t("Members and groups") },
            { key: "/admin/audit", icon: <AuditOutlined />, label: t("Audit log") },
            { key: "/admin/system", icon: <ToolOutlined />, label: t("System") },
          ],
        }]
      : []),
  ];

  const account: MenuProps["items"] = [
    { key: "who", disabled: true, label: <div><div><b>{user!.displayName}</b></div><Typography.Text type="secondary">@{user!.username}</Typography.Text></div> },
    { type: "divider" },
    { key: "/settings", icon: <SettingOutlined />, label: t("Account settings") },
    { key: "logout", icon: <LogoutOutlined />, label: t("Sign out"), danger: true },
  ];

  return (
    <Layout style={{ minHeight: "100vh" }}>
      <Sider collapsible collapsed={collapsed} onCollapse={setCollapsed} breakpoint="lg" width={216} theme="light"
        style={{ borderInlineEnd: "1px solid var(--ant-color-border-secondary, rgba(5,5,5,.06))", position: "sticky", top: 0, height: "100vh" }}>
        <a href="/" onClick={(e) => { e.preventDefault(); navigate("/"); }}><Brand collapsed={collapsed} /></a>
        <Menu mode="inline" selectedKeys={[section(path)]} items={items} onClick={(e) => navigate(e.key)} style={{ borderInlineEnd: "none" }} />
      </Sider>
      <Layout>
        <Header style={{ position: "sticky", top: 0, zIndex: 10, borderBottom: "1px solid var(--ant-color-border-secondary, rgba(5,5,5,.06))" }}>
          <Flex align="center" justify="space-between" gap={16} style={{ height: "100%" }}>
            <Flex align="center" gap={12} style={{ minWidth: 0, flex: 1 }}>
              <Select style={{ width: 200 }} placeholder={t("Go to a knowledge base")} value={kbSlug ?? null} showSearch
                optionFilterProp="label" loading={!kbs.ready}
                options={kbs.data?.map((k) => ({ value: k.slug, label: k.name }))}
                onChange={(slug: string) => navigate(`/kb/${slug}`)} />
              <Input.Search style={{ maxWidth: 360 }} placeholder={t("Search notes…")} allowClear value={q}
                onChange={(e) => setQ(e.target.value)}
                onSearch={(v) => { if (v.trim()) { navigate(`/search?q=${encodeURIComponent(v.trim())}`); setQ(""); } }} />
            </Flex>
            <Flex align="center" gap={12}>
              <PrefSwitches />
              <Dropdown menu={{
                items: account, onClick: async ({ key }) => {
                  if (key === "logout") { await logout(); navigate("/login"); } else navigate(key);
                },
              }}>
                <Button type="text" style={{ height: 40 }}>
                  <Avatar size="small" icon={<UserOutlined />} />
                  <span>{user!.displayName}</span>
                  {admin && <Tag color="volcano" style={{ marginInlineEnd: 0 }}>{t("Admin")}</Tag>}
                </Button>
              </Dropdown>
            </Flex>
          </Flex>
        </Header>
        <Content style={bleed ? { padding: 0 } : { padding: 24 }}>
          <div style={bleed ? undefined : { maxWidth: 1240, margin: "0 auto" }}>{children}</div>
        </Content>
      </Layout>
    </Layout>
  );
}

/** Sign-in, setup and CLI approval: a centred card, the chipmunk, and the language and theme switches. */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <Layout style={{ minHeight: "100vh" }}>
      <Flex justify="space-between" align="center" style={{ padding: "12px 20px" }}>
        <Brand />
        <PrefSwitches />
      </Flex>
      <Flex justify="center" align="flex-start" style={{ padding: "6vh 16px 48px", flex: 1 }}>
        <div style={{ width: "100%", maxWidth: 420 }}>{children}</div>
      </Flex>
    </Layout>
  );
}
