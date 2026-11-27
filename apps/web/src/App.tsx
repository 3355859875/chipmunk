import { Button, Card, Flex, Spin } from "antd";
import { type ReactNode, Suspense, lazy } from "react";
import { AppShell, AuthShell } from "./components/AppShell";
import { ChipmunkEmpty } from "./components/common";
import { t } from "./i18n";
import { usePrefs } from "./prefs";
import { Redirect, match, navigate, useLocation } from "./router";
import { useSession } from "./session";
import { Agents } from "./pages/Agents";
import { Login, Setup } from "./pages/Auth";
import { CliAuthorize, CliDevice } from "./pages/Cli";
import { Doc, ResolveNote } from "./pages/Doc";
import { KbDetail } from "./pages/KbDetail";
import { Kbs } from "./pages/Kbs";
import { Overview } from "./pages/Overview";
import { SearchPage } from "./pages/Search";
import { Settings } from "./pages/Settings";

// Loaded when first opened: the graph engine and the admin pages are not needed on most visits.
const GraphPage = lazy(() => import("./pages/Graph").then((m) => ({ default: m.GraphPage })));
const AuditPage = lazy(() => import("./pages/admin/Audit").then((m) => ({ default: m.AuditPage })));
const Members = lazy(() => import("./pages/admin/Members").then((m) => ({ default: m.Members })));
const ApiDocs = lazy(() => import("./pages/ApiDocs").then((m) => ({ default: m.ApiDocs })));
const SystemPage = lazy(() => import("./pages/admin/System").then((m) => ({ default: m.SystemPage })));

const Fallback = () => <Flex justify="center" style={{ paddingTop: 80 }}><Spin /></Flex>;

type Route = { path: string; render: (p: Record<string, string>) => ReactNode; bleed?: boolean; bare?: boolean; admin?: boolean };

const ROUTES: Route[] = [
  { path: "/", render: () => <Overview /> },
  { path: "/kbs", render: () => <Kbs /> },
  { path: "/kb/:slug", render: (p) => <KbDetail slug={p.slug!} /> },
  { path: "/doc/:id", render: (p) => <Doc id={p.id!} /> },
  { path: "/note/:title", render: (p) => <ResolveNote title={p.title!} /> },
  { path: "/search", render: () => <SearchPage /> },
  { path: "/graph", render: () => <GraphPage /> },
  { path: "/agents", render: () => <Agents /> },
  { path: "/keys", render: () => <Redirect to="/agents" /> },
  { path: "/settings", render: () => <Settings /> },
  { path: "/docs/api", render: () => <ApiDocs /> },
  { path: "/admin", render: () => <Redirect to="/admin/members" />, admin: true },
  { path: "/admin/members", render: () => <Members />, admin: true },
  { path: "/admin/audit", render: () => <AuditPage />, admin: true },
  { path: "/admin/system", render: () => <SystemPage />, admin: true },
  { path: "/cli/authorize", render: () => <CliAuthorize />, bare: true },
  { path: "/cli/device", render: () => <CliDevice />, bare: true },
];

export function App() {
  const s = useSession();
  const { path, href } = useLocation();
  usePrefs(); // re-render on language change

  if (!s.loaded) return <Flex justify="center" style={{ paddingTop: "30vh" }}><Spin size="large" /></Flex>;

  if (s.needsSetup) return path === "/setup" ? <AuthShell><Setup /></AuthShell> : <Redirect to="/setup" />;
  if (path === "/setup") return <Redirect to="/" />;
  if (!s.user) {
    if (path === "/login") return <AuthShell><Login /></AuthShell>;
    return <Redirect to={`/login?next=${encodeURIComponent(href)}`} />;
  }
  if (path === "/login") return <Redirect to="/" />;

  for (const r of ROUTES) {
    const params = match(r.path, path);
    if (!params) continue;
    if (r.admin && s.user.role !== "admin") return <Redirect to="/" />;
    if (r.bare) return <AuthShell>{r.render(params)}</AuthShell>;
    return <AppShell bleed={r.bleed}><Suspense fallback={<Fallback />}>{r.render(params)}</Suspense></AppShell>;
  }
  return (
    <AppShell>
      <Card>
        <ChipmunkEmpty title={t("Nothing here")}>{t("This page does not exist, or it has moved.")}</ChipmunkEmpty>
        <Flex justify="center" style={{ marginTop: 12 }}><Button type="primary" onClick={() => navigate("/")}>{t("Back to overview")}</Button></Flex>
      </Card>
    </AppShell>
  );
}
