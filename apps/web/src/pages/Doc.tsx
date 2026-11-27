import type { DocumentFull, Graph, KnowledgeBase, SearchHit } from "@chipmunk/sdk";
import { DeleteOutlined, EditOutlined } from "@ant-design/icons";
import { DownloadOutlined } from "@ant-design/icons";
import { Breadcrumb, Button, Card, Flex, Popconfirm, Space, Tag, Typography } from "antd";
import DOMPurify from "dompurify";
import { marked } from "marked";
import { type MouseEvent, useMemo, useState } from "react";
import { api, get } from "../api";
import { ChipmunkEmpty, ErrorAlert, Loading, useUi, when } from "../components/common";
import { useLoad } from "../hooks";
import { t } from "../i18n";
import { Link, Redirect, navigate } from "../router";
import { NoteEditor, sourceLabel } from "./KbDetail";

const size = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Markdown → safe HTML, with [[wikilinks]] turned into note links and links to image documents marked. */
function render(md: string, titles: Map<string, string>, imageIds: Set<string>): string {
  const linked = md.replace(/\[\[([^\]|#\n]+)(#[^\]|\n]*)?(?:\|([^\]\n]*))?\]\]/g, (_, target: string, _h, label?: string) => {
    const id = titles.get(target.trim().toLowerCase());
    const href = id ? `/doc/${id}` : `/note/${encodeURIComponent(target.trim())}`;
    return `<a class="wikilink${id ? "" : " ghost"}" href="${esc(href)}">${esc((label ?? target).trim())}</a>`;
  });
  const html = DOMPurify.sanitize(marked.parse(linked, { async: false, gfm: true }) as string);
  return html.replace(/<a href="\/doc\/(doc_[A-Za-z0-9]+)"/g, (m, id: string) => (imageIds.has(id) ? `${m} class="imagelink"` : m));
}

export function Doc({ id }: { id: string }) {
  const doc = useLoad(() => get<{ doc: DocumentFull }>(`/docs/${id}`).then((r) => r.doc), [id]);
  const kbId = doc.data?.kbId;
  const graph = useLoad(() => (kbId ? get<Graph>(`/graph?kb=${kbId}`) : Promise.resolve({ nodes: [], links: [] })), [kbId]);
  const kb = useLoad(() => (kbId ? get<{ kb: KnowledgeBase }>(`/kbs/${kbId}`).then((r) => r.kb) : Promise.resolve(null)), [kbId]);
  const [editing, setEditing] = useState(false);
  const ui = useUi();

  const { html, backlinks, images } = useMemo(() => {
    const titles = new Map<string, string>();
    const imageIds = new Set<string>();
    for (const n of graph.data?.nodes ?? []) {
      if (n.kind === "image") imageIds.add(n.id);
      else if (!n.ghost) titles.set(n.title.toLowerCase(), n.id);
    }
    const byId = new Map(graph.data?.nodes.map((n) => [n.id, n]));
    const back = (graph.data?.links ?? []).flatMap((l) => {
      const other = l.target === id ? l.source : l.source === id ? l.target : null;
      const n = other ? byId.get(other) : undefined;
      return n && !n.ghost ? [n] : [];
    });
    // The card already shows the title; drop a leading "# Title" that repeats it.
    const body = doc.data ? doc.data.content.replace(/^\s*#\s+(.+?)\s*#*\s*(\n|$)/, (m, h: string) => (h.trim() === doc.data!.title ? "" : m)) : "";
    return {
      html: doc.data ? render(body, titles, imageIds) : "",
      backlinks: back.filter((n) => n.kind !== "image"),
      images: doc.data?.kind === "note" ? back.filter((n) => n.kind === "image") : [],
    };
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
    try {
      await api("DELETE", `/docs/${id}`);
      ui.ok(t("Deleted"));
      navigate(`/kb/${doc.data!.kbSlug}`);
    } catch (e) {
      ui.fail(e);
    }
  };

  const d = doc.data;
  const canEdit = !!kb.data && kb.data.access !== "reader";
  return (
    <>
      <Breadcrumb style={{ marginBottom: 12 }} items={[
        { title: <Link to="/kbs">{t("Knowledge bases")}</Link> },
        { title: d ? <Link to={`/kb/${d.kbSlug}`}>{kb.data?.name ?? d.kbSlug}</Link> : "…" },
        { title: d?.title ?? "…" },
      ]} />
      <ErrorAlert error={doc.error} />
      <Loading ready={doc.ready && graph.ready} rows={10}>
        {d && (
          <Flex gap={16} align="flex-start" wrap>
            <Card style={{ flex: "1 1 620px", minWidth: 0 }}
              title={<Typography.Title level={4} style={{ margin: 0 }}>{d.title}</Typography.Title>}
              extra={canEdit && (
                <Space>
                  <Button icon={<EditOutlined />} onClick={() => setEditing(true)}>{t("Edit")}</Button>
                  <Popconfirm title={t("Delete “{title}”? This cannot be undone.", { title: d.title })} okButtonProps={{ danger: true }} onConfirm={remove}>
                    <Button danger icon={<DeleteOutlined />}>{t("Delete")}</Button>
                  </Popconfirm>
                </Space>
              )}>
              <div className="md" onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />
            </Card>
            <Flex vertical gap={16} style={{ flex: "0 0 260px" }}>
              <Card size="small" title={t("Details")}>
                <Flex vertical gap={6} style={{ fontSize: 13 }}>
                  <div><Typography.Text type="secondary">{t("Updated")}</Typography.Text> · {when(d.updatedAt)}</div>
                  {d.createdBy && <div><Typography.Text type="secondary">{t("Author")}</Typography.Text> · @{d.createdBy}</div>}
                  <div><Typography.Text type="secondary">{t("Source")}</Typography.Text> · {sourceLabel(d.sourceType)}</div>
                  {d.sourceUrl && <div style={{ wordBreak: "break-all" }}><Typography.Text type="secondary">{t("Address")}</Typography.Text> · <a href={d.sourceUrl} target="_blank" rel="noreferrer noopener">{d.sourceUrl}</a></div>}
                  {d.filename && <div><Typography.Text type="secondary">{t("File")}</Typography.Text> · {d.filename}</div>}
                  {d.parentId && <div><Typography.Text type="secondary">{t("From")}</Typography.Text> · <Link to={`/doc/${d.parentId}`}>{t("the document it was taken from")}</Link></div>}
                  {d.file && (
                    <div><a href={`/api/docs/${d.id}/file`} download={d.filename ?? undefined}><DownloadOutlined /> {d.kind === "image" ? t("Download image") : t("Download original")}</a>
                      <Typography.Text type="secondary"> · {size(d.file.size)}</Typography.Text></div>
                  )}
                  <div><Typography.Text type="secondary">ID</Typography.Text> · <Typography.Text code copyable style={{ fontSize: 12 }}>{d.id}</Typography.Text></div>
                </Flex>
              </Card>
              {images.length > 0 && (
                <Card size="small" title={`${t("Images")} · ${images.length}`}>
                  <Flex gap={6} wrap>
                    {images.map((n) => (
                      <img key={n.id} src={`/api/docs/${n.id}/file`} alt={n.title} title={n.title} onClick={() => navigate(`/doc/${n.id}`)}
                        style={{ width: 72, height: 54, objectFit: "cover", borderRadius: 4, cursor: "pointer", border: "1px solid var(--ant-color-border-secondary, #eee)" }} />
                    ))}
                  </Flex>
                </Card>
              )}
              <Card size="small" title={t("Linked notes")}>
                {backlinks.length
                  ? <Flex gap={6} wrap>{backlinks.map((n) => <Tag key={n.id} style={{ cursor: "pointer" }} onClick={() => navigate(`/doc/${n.id}`)}>{n.title}</Tag>)}</Flex>
                  : <Typography.Text type="secondary">{t("No links yet")}</Typography.Text>}
              </Card>
            </Flex>
          </Flex>
        )}
      </Loading>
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
    <Loading ready={r.ready}>
      <Card><ChipmunkEmpty title={t("“{title}” has no note yet", { title })}>{t("Notes link to it, but nobody has written it. Editors can create a note with this title.")}</ChipmunkEmpty></Card>
    </Loading>
  );
}
