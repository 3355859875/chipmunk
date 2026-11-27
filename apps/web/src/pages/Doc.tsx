import type { DocumentFull, Graph, SearchHit } from "@chipmunk/sdk";
import DOMPurify from "dompurify";
import { marked } from "marked";
import { type MouseEvent, useMemo, useState } from "react";
import { api, get } from "../api";
import { Hop } from "../components/Hop";
import { Icon } from "../components/icons";
import { Empty, ErrorBox, toast, when } from "../components/ui";
import { useLoad } from "../hooks";
import { t } from "../i18n";
import { Link, Redirect, navigate } from "../router";
import { NoteEditor } from "./Kb";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Markdown → safe HTML, with [[wikilinks]] turned into note links. */
function render(md: string, titles: Map<string, string>): string {
  const linked = md.replace(/\[\[([^\]|#\n]+)(#[^\]|\n]*)?(?:\|([^\]\n]*))?\]\]/g, (_, target: string, _h, label?: string) => {
    const id = titles.get(target.trim().toLowerCase());
    const href = id ? `/doc/${id}` : `/note/${encodeURIComponent(target.trim())}`;
    return `<a class="wikilink${id ? "" : " ghost"}" href="${esc(href)}">${esc((label ?? target).trim())}</a>`;
  });
  return DOMPurify.sanitize(marked.parse(linked, { async: false, gfm: true }) as string);
}

export function Doc({ id }: { id: string }) {
  const doc = useLoad(() => get<{ doc: DocumentFull }>(`/docs/${id}`).then((r) => r.doc), [id]);
  const kbId = doc.data?.kbId;
  const graph = useLoad(() => (kbId ? get<Graph>(`/graph?kb=${kbId}`) : Promise.resolve({ nodes: [], links: [] })), [kbId]);
  const kb = useLoad(() => (kbId ? get<{ kb: { access: string; name: string } }>(`/kbs/${kbId}`).then((r) => r.kb) : Promise.resolve(null)), [kbId]);
  const [editing, setEditing] = useState(false);

  const { html, backlinks } = useMemo(() => {
    const titles = new Map<string, string>();
    for (const n of graph.data?.nodes ?? []) if (!n.ghost) titles.set(n.title.toLowerCase(), n.id);
    const byId = new Map(graph.data?.nodes.map((n) => [n.id, n]));
    const back = (graph.data?.links ?? []).flatMap((l) => {
      const other = l.target === id ? l.source : l.source === id ? l.target : null;
      const n = other ? byId.get(other) : undefined;
      return n && !n.ghost ? [n] : [];
    });
    return { html: doc.data ? render(doc.data.content, titles) : "", backlinks: back };
  }, [doc.data, graph.data, id]);

  // Internal links go through the router instead of reloading the page.
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const a = (e.target as HTMLElement).closest("a");
    const href = a?.getAttribute("href");
    if (!href?.startsWith("/") || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    navigate(href);
  };

  const remove = async () => {
    if (!confirm(t("Delete “{title}”? This cannot be undone.", { title: doc.data!.title }))) return;
    try {
      await api("DELETE", `/docs/${id}`);
      toast(t("Deleted"));
      navigate(`/kb/${doc.data!.kbSlug}`);
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const d = doc.data;
  return (
    <>
      {d && <Link to={`/kb/${d.kbSlug}`} className="btn ghost" style={{ marginLeft: -10 }}><Icon name="back" />{kb.data?.name ?? d.kbSlug}</Link>}
      <ErrorBox error={doc.error} />
      <Hop ready={doc.ready && graph.ready}>
        {d && (
          <article className="card doc">
            <div className="doc-meta">
              <span className="mono">{d.id}</span><span>·</span>
              {d.filename && <><span>{d.filename}</span><span>·</span></>}
              <span>{t("updated {when}", { when: when(d.updatedAt) })}</span>
              {d.createdBy && <><span>·</span><span>@{d.createdBy}</span></>}
              <span className="spacer" />
              {(kb.data && kb.data.access !== "reader") && (
                <>
                  <button className="btn ghost" onClick={() => setEditing(true)}><Icon name="edit" />{t("Edit")}</button>
                  <button className="btn ghost danger" onClick={remove}><Icon name="trash" />{t("Delete")}</button>
                </>
              )}
            </div>
            {!/^#\s/m.test(d.content.split("\n").find((l) => l.trim()) ?? "") && <h1 style={{ margin: "0 0 14px" }}>{d.title}</h1>}
            <div className="md" onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />
            {backlinks.length > 0 && (
              <div className="backlinks">
                <h2 style={{ marginLeft: 0 }}>{t("Linked notes")}</h2>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {backlinks.map((n) => <Link key={n.id} to={`/doc/${n.id}`} className="badge accent">{n.title}</Link>)}
                </div>
              </div>
            )}
          </article>
        )}
      </Hop>
      {editing && d && <NoteEditor doc={d} onClose={() => setEditing(false)} onSaved={() => doc.reload()} />}
    </>
  );
}

/** /note/:title — a [[link]] by title: open the note, or say it does not exist yet. */
export function ResolveNote({ title }: { title: string }) {
  const r = useLoad(() => get<{ hits: SearchHit[] }>(`/search?limit=50&q=${encodeURIComponent(title)}`).then((x) => x.hits), [title]);
  const hit = r.data?.find((h) => h.title.toLowerCase() === title.toLowerCase());
  if (hit) return <Redirect to={`/doc/${hit.docId}`} />;
  return (
    <Hop ready={r.ready}>
      <div className="card"><Empty title={t("“{title}” has no note yet", { title })}>{t("Notes link to it, but nobody has written it. Editors can create a note with this title.")}</Empty></div>
    </Hop>
  );
}
