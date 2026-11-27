import type { KnowledgeBase, SearchHit } from "@chipmunk/sdk";
import { useEffect, useState } from "react";
import { get } from "../api";
import { Hop } from "../components/Hop";
import { Icon } from "../components/icons";
import { Empty, ErrorBox } from "../components/ui";
import { useLoad } from "../hooks";
import { t } from "../i18n";
import { Link, navigate, useLocation } from "../router";

/** «hit» marks from the server → <mark>, without touching HTML. */
function Snippet({ text }: { text: string }) {
  const parts = text.split(/(«[^»]*»)/g);
  return <>{parts.map((p, i) => (p.startsWith("«") && p.endsWith("»") ? <mark key={i}>{p.slice(1, -1)}</mark> : p))}</>;
}

export function SearchPage() {
  const { query } = useLocation();
  const q = query.get("q") ?? "", kb = query.get("kb") ?? "";
  const [text, setText] = useState(q);
  const kbs = useLoad(() => get<{ kbs: KnowledgeBase[] }>("/kbs").then((r) => r.kbs), []);
  const hits = useLoad(
    () => (q.trim() ? get<{ hits: SearchHit[] }>(`/search?limit=30&q=${encodeURIComponent(q)}${kb ? `&kb=${kb}` : ""}`).then((r) => r.hits) : Promise.resolve([])),
    [q, kb],
  );

  // Search as you type, a beat after the last key.
  useEffect(() => {
    if (text === q) return;
    const h = setTimeout(() => {
      const p = new URLSearchParams();
      if (text.trim()) p.set("q", text.trim());
      if (kb) p.set("kb", kb);
      navigate(`/search${p.size ? `?${p}` : ""}`, { replace: true });
    }, 280);
    return () => clearTimeout(h);
  }, [text, q, kb]);

  return (
    <>
      <h1>{t("Search")}</h1>
      <p className="lead">{t("Full-text search across every knowledge base you can read. Agents run the same search with chipmunk search.")}</p>
      <div style={{ display: "flex", gap: 10, marginBottom: 18 }}>
        <div className="searchbox" style={{ flex: 1 }}>
          <Icon name="search" />
          <input className="input" autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={t("Search notes…")} />
        </div>
        <select className="select" style={{ width: 200, height: 44, borderRadius: 12 }} value={kb}
          onChange={(e) => navigate(`/search?${new URLSearchParams({ ...(q ? { q } : {}), ...(e.target.value ? { kb: e.target.value } : {}) })}`, { replace: true })}>
          <option value="">{t("All knowledge bases")}</option>
          {kbs.data?.map((k) => <option key={k.id} value={k.slug}>{k.name}</option>)}
        </select>
      </div>
      <ErrorBox error={hits.error} />
      {q.trim() && (
        <Hop ready={hits.ready}>
          {hits.data?.length === 0 ? (
            <div className="card"><Empty title={t("No matches")}>{t("Try fewer or different words; Chinese and English terms are matched as written.")}</Empty></div>
          ) : (
            <div className="card list">
              {hits.data?.map((h) => (
                <Link key={h.docId} to={`/doc/${h.docId}`} className="item" style={{ alignItems: "flex-start" }}>
                  <Icon name="file" className="muted" />
                  <div className="main">
                    <div className="title">{h.title}</div>
                    <div className="small" style={{ color: "var(--fg-2)", marginTop: 3, whiteSpace: "normal" }}><Snippet text={h.snippet.replace(/\s+/g, " ")} /></div>
                  </div>
                  <span className="badge">{h.kbSlug}</span>
                </Link>
              ))}
            </div>
          )}
        </Hop>
      )}
    </>
  );
}
