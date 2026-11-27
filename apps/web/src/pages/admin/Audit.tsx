import type { AuditEntry, KnowledgeBase } from "@chipmunk/sdk";
import { DownloadOutlined } from "@ant-design/icons";
import { Button, Card, DatePicker, Flex, Input, Select, Table, Tag, Typography } from "antd";
import { useEffect, useState } from "react";
import { get } from "../../api";
import { ErrorAlert, PageHeader, dateTime, useUi } from "../../components/common";
import { useLoad } from "../../hooks";
import { t } from "../../i18n";
import { useLocation } from "../../router";
import { actionLabel, entrySummary } from "../../auditText";

const CATEGORIES = () => [
  { value: "", label: t("All actions") },
  { value: "auth.", label: t("Sign-ins") },
  { value: "user.", label: t("Accounts") },
  { value: "group.", label: t("Groups") },
  { value: "kb.", label: t("Knowledge bases and access") },
  { value: "key.", label: t("API keys") },
  { value: "doc.", label: t("Documents") },
  { value: "agent.", label: t("Agent queries") },
];

const VIA: Record<AuditEntry["via"], { label: () => string; color?: string }> = {
  session: { label: () => t("Web") },
  key: { label: () => t("API key"), color: "blue" },
  anonymous: { label: () => t("Anonymous"), color: "orange" },
  system: { label: () => t("System") },
};

type Filters = { action: string; actor: string; kb: string; from?: string; to?: string };

export function AuditPage() {
  const { query } = useLocation();
  const [f, setF] = useState<Filters>({ action: query.get("action") ?? "", actor: "", kb: "" });
  const [rows, setRows] = useState<AuditEntry[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const kbs = useLoad(() => get<{ kbs: KnowledgeBase[] }>("/kbs").then((r) => r.kbs), []);
  const ui = useUi();

  const params = (before?: number | null) => {
    const p = new URLSearchParams();
    if (f.action) p.set("action", f.action);
    if (f.actor.trim()) p.set("actor", f.actor.trim());
    if (f.kb) p.set("kb", f.kb);
    if (f.from) p.set("from", f.from);
    if (f.to) p.set("to", f.to);
    if (before) p.set("before", String(before));
    return p;
  };

  const load = async (more: boolean) => {
    setBusy(true);
    setErr(null);
    try {
      const p = params(more ? next : null);
      p.set("limit", "50");
      const r = await get<{ entries: AuditEntry[]; next: number | null }>(`/audit?${p}`);
      setRows((x) => (more ? [...x, ...r.entries] : r.entries));
      setNext(r.next);
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => { void load(false); }, [f.action, f.kb, f.from, f.to]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <PageHeader title={t("Audit log")}
        sub={t("Sign-ins, changes to accounts, access and documents, and every search and read an agent makes with an API key. Entries cannot be edited.")}
        extra={<Button icon={<DownloadOutlined />} href={`/api/audit/export.csv?${params()}`} onClick={() => ui.ok(t("Exporting…"))}>{t("Export CSV")}</Button>} />
      <Card>
        <Flex gap={12} wrap style={{ marginBottom: 16 }}>
          <Select style={{ width: 200 }} value={f.action} onChange={(v) => setF({ ...f, action: v })} options={CATEGORIES()} />
          <Select style={{ width: 200 }} value={f.kb} onChange={(v) => setF({ ...f, kb: v })}
            options={[{ value: "", label: t("All knowledge bases") }, ...(kbs.data ?? []).map((k) => ({ value: k.id, label: k.name }))]} />
          <Input.Search style={{ width: 220 }} placeholder={t("Username")} allowClear value={f.actor}
            onChange={(e) => setF({ ...f, actor: e.target.value })} onSearch={() => load(false)} />
          <DatePicker.RangePicker onChange={(v) => setF({
            ...f,
            from: v?.[0] ? v[0].startOf("day").toISOString() : undefined,
            to: v?.[1] ? v[1].endOf("day").toISOString() : undefined,
          })} />
        </Flex>
        <ErrorAlert error={err} />
        <Table<AuditEntry> rowKey="id" size="middle" loading={busy && !rows.length} dataSource={rows} pagination={false} scroll={{ x: 900 }}
          columns={[
            { title: t("Time"), dataIndex: "at", width: 180, render: (v) => dateTime(v) },
            { title: t("Who"), dataIndex: "actor", width: 140, render: (a: AuditEntry["actor"]) => (a ? a.name : <Typography.Text type="secondary">—</Typography.Text>) },
            { title: t("How"), dataIndex: "via", width: 100, render: (v: AuditEntry["via"]) => <Tag color={VIA[v].color}>{VIA[v].label()}</Tag> },
            { title: t("Action"), dataIndex: "action", width: 180, render: (v) => actionLabel(v) },
            { title: t("Knowledge base"), dataIndex: "kb", width: 150, render: (k: AuditEntry["kb"]) => (k ? k.name ?? <Typography.Text type="secondary">{t("deleted")}</Typography.Text> : "") },
            { title: t("Details"), key: "d", ellipsis: true, render: (_, e) => entrySummary(e) },
            { title: "IP", dataIndex: "ip", width: 130, render: (v) => <Typography.Text type="secondary" style={{ fontSize: 12 }}>{v}</Typography.Text> },
          ]} />
        {next && <Flex justify="center" style={{ marginTop: 16 }}><Button loading={busy} onClick={() => load(true)}>{t("Load more")}</Button></Flex>}
      </Card>
    </>
  );
}
