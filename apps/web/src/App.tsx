import { type ReactNode, useEffect, useRef, useState } from "react";
import { ChipmunkIcon } from "./components/Chipmunk";
import { Hop } from "./components/Hop";
import { Icon } from "./components/icons";
import { Toasts } from "./components/ui";
import { t } from "./i18n";
import { type Lang, setPrefs, usePrefs } from "./prefs";
import { Link, Redirect, match, navigate, useLocation } from "./router";
import { useSession } from "./session";
import { Admin } from "./pages/Admin";
import { CliAuthorize, CliDevice } from "./pages/Cli";
import { Doc, ResolveNote } from "./pages/Doc";
import { GraphPage } from "./pages/Graph";
import { Home } from "./pages/Home";
import { Kb } from "./pages/Kb";
import { Keys } from "./pages/Keys";
import { Login, Setup } from "./pages/Auth";
import { SearchPage } from "./pages/Search";
import { Settings } from "./pages/Settings";

type Route = { path: string; render: (p: Record<string, string>) => ReactNode; wide?: boolean; bare?: boolean; admin?: boolean };

const ROUTES: Route[] = [
  { path: "/", render: () => <Home /> },
  { path: "/kb/:slug", render: (p) => <Kb slug={p.slug!} /> },
  { path: "/doc/:id", render: (p) => <Doc id={p.id!} /> },
  { path: "/note/:title", render: (p) => <ResolveNote title={p.title!} /> },
  { path: "/search", render: () => <SearchPage /> },
  { path: "/graph", render: () => <GraphPage />, wide: true },
  { path: "/keys", render: () => <Keys /> },
  { path: "/admin", render: () => <Admin />, admin: true },
  { path: "/settings", render: () => <Settings /> },
  { path: "/cli/authorize", render: () => <CliAuthorize />, bare: true },
  { path: "/cli/device", render: () => <CliDevice />, bare: true },
];

export function App() {
  const s = useSession();
  const { path, href } = useLocation();
  usePrefs(); // re-render on language change

  if (!s.loaded) return <div className="page" style={{ paddingTop: 80 }}><Hop ready={false}>{null}</Hop></div>;

  if (s.needsSetup) return path === "/setup" ? <Shell bare><Setup /></Shell> : <Redirect to="/setup" />;
  if (path === "/setup") return <Redirect to="/" />;
  if (!s.user) {
    if (path === "/login") return <Shell bare><Login /></Shell>;
    return <Redirect to={`/login?next=${encodeURIComponent(href)}`} />;
  }
  if (path === "/login") return <Redirect to="/" />;

  for (const r of ROUTES) {
    const params = match(r.path, path);
    if (!params) continue;
    if (r.admin && s.user.role !== "admin") return <Redirect to="/" />;
    return <Shell bare={r.bare} wide={r.wide}>{r.render(params)}</Shell>;
  }
  return <Shell><div className="empty"><div className="title">{t("Nothing here")}</div><Link className="btn" to="/">{t("Back home")}</Link></div></Shell>;
}

function Shell({ children, bare, wide }: { children: ReactNode; bare?: boolean; wide?: boolean }) {
  return (
    <>
      <TopBar bare={bare} />
      <main className={`page${wide ? " wide" : ""}`}>{children}</main>
      <Toasts />
    </>
  );
}

function TopBar({ bare }: { bare?: boolean }) {
  const { user } = useSession();
  const { path } = useLocation();
  const tabs = [
    { to: "/", label: t("Knowledge bases"), on: path === "/" || path.startsWith("/kb/") || path.startsWith("/doc/") },
    { to: "/search", label: t("Search"), on: path === "/search" },
    { to: "/graph", label: t("Graph"), on: path === "/graph" },
    { to: "/keys", label: t("API keys"), on: path === "/keys" },
    ...(user?.role === "admin" ? [{ to: "/admin", label: t("Admin"), on: path === "/admin" }] : []),
  ];
  return (
    <header className="topbar">
      <Link to="/" className="brand"><ChipmunkIcon />chipmunk</Link>
      {!bare && user ? (
        <nav className="nav">{tabs.map((x) => <Link key={x.to} to={x.to} className={x.on ? "on" : ""}>{x.label}</Link>)}</nav>
      ) : <span />}
      <div className="topright">
        <LangSwitch />
        <ThemeToggle />
        {user && !bare && <UserMenu />}
      </div>
    </header>
  );
}

/** 中 / EN, beside the theme toggle on every page (also kept in localStorage). */
function LangSwitch() {
  const { lang } = usePrefs();
  const opts: [Lang, string, string][] = [["zh", "中", "中文"], ["en", "EN", "English"]];
  return (
    <div className="seg small" role="group" aria-label={t("Language")}>
      {opts.map(([v, short, long]) => (
        <button key={v} type="button" className={lang === v ? "on" : ""} aria-pressed={lang === v} title={long} lang={v === "zh" ? "zh-CN" : "en"}
          onClick={() => setPrefs({ lang: v })}>{short}</button>
      ))}
    </div>
  );
}

function ThemeToggle() {
  const { theme } = usePrefs();
  const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  return (
    <button className="btn ghost icon" title={t("Theme")} aria-label={t("Theme")} onClick={() => setPrefs({ theme: dark ? "light" : "dark" })}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round">
        {dark ? <path d="M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4" />
          : <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />}
      </svg>
    </button>
  );
}

function UserMenu() {
  const { user, logout } = useSession();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    addEventListener("mousedown", close);
    return () => removeEventListener("mousedown", close);
  }, [open]);
  return (
    <div style={{ position: "relative" }} ref={ref}>
      <button className="btn ghost" onClick={() => setOpen(!open)}><Icon name="user" />{user!.displayName}</button>
      {open && (
        <div className="menu" onClick={() => setOpen(false)}>
          <div className="who"><b>{user!.displayName}</b><div className="muted small">@{user!.username} · {user!.role === "admin" ? t("admin") : t("member")}</div></div>
          <Link to="/settings">{t("Settings")}</Link>
          <button onClick={async () => { await logout(); navigate("/login"); }}>{t("Sign out")}</button>
        </div>
      )}
    </div>
  );
}
