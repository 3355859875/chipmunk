import type { KnowledgeBase, SearchHit } from "@chipmunk/sdk";
import { FileTextOutlined } from "@ant-design/icons";
import { Card, Flex, Input, List, Select, Tag, Typography } from "antd";
import { useEffect, useState } from "react";
import { get } from "../api";
import { ChipmunkEmpty, ErrorAlert, Loading, PageHeader, Snippet } from "../components/common";
import { useLoad } from "../hooks";
import { t } from "../i18n";
import { Link, navigate, useLocation } from "../router";

export function SearchPage() {
  const { query } = useLocation();
  const q = query.get("q") ?? "", kb = query.get("kb") ?? "";
  const [text, setText] = useState(q);
  const kbs = useLoad(() => get<{ kbs: KnowledgeBase[] }>("/kbs").then((r) => r.kbs), []);
  const hits = useLoad(
    () => (q.trim() ? get<{ hits: SearchHit[] }>(`/search?limit=30&q=${encodeURIComponent(q)}${kb ? `&kb=${kb}` : ""}`).then((r) => r.hits) : Promise.resolve([])),
    [q, kb],
  );
  useEffect(() => setText(q), [q]);

  const go = (next: { q?: string; kb?: string }) => {
    const p = new URLSearchParams();
    const nq = (next.q ?? q).trim(), nkb = next.kb ?? kb;
    if (nq) p.set("q", nq);
    if (nkb) p.set("kb", nkb);
    navigate(`/search${p.size ? `?${p}` : ""}`, { replace: true });
  };

  // Search as you type, a beat after the last key.
  useEffect(() => {
    if (text === q) return;
    const h = setTimeout(() => go({ q: text }), 280);
    return () => clearTimeout(h);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <PageHeader title={t("Search")} sub={t("Full-text search across every knowledge base you can read. Agents run the same search with chipmunk search.")} />
      <Flex gap={12} style={{ marginBottom: 16 }} wrap>
        <Input.Search size="large" autoFocus allowClear value={text} onChange={(e) => setText(e.target.value)} onSearch={(v) => go({ q: v })}
          placeholder={t("Search notes…")} style={{ flex: "1 1 420px" }} />
        <Select size="large" style={{ width: 220 }} value={kb} onChange={(v) => go({ kb: v })}
          options={[{ value: "", label: t("All knowledge bases") }, ...(kbs.data ?? []).map((k) => ({ value: k.slug, label: k.name }))]} />
      </Flex>
      <ErrorAlert error={hits.error} />
      {q.trim() ? (
        <Loading ready={hits.ready}>
          <Card styles={{ body: { padding: "4px 20px" } }}>
            <List dataSource={hits.data ?? []}
              locale={{ emptyText: <ChipmunkEmpty title={t("No matches")}>{t("Try fewer or different words; Chinese and English terms are matched as written.")}</ChipmunkEmpty> }}
              renderItem={(h) => (
                <List.Item extra={<Tag>{h.kbSlug}</Tag>}>
                  <List.Item.Meta avatar={<FileTextOutlined style={{ fontSize: 18, marginTop: 4 }} />}
                    title={<Link to={`/doc/${h.docId}`}>{h.title}</Link>}
                    description={<Typography.Text type="secondary"><Snippet text={h.snippet} /></Typography.Text>} />
                </List.Item>
              )} />
          </Card>
        </Loading>
      ) : (
        <Card><ChipmunkEmpty title={t("Type to search")}>{t("Words of three or more characters use the full-text index; shorter ones (common in Chinese) still match.")}</ChipmunkEmpty></Card>
      )}
    </>
  );
}
