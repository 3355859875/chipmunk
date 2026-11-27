import type { DirectoryUser, DocumentFull, DocumentSummary, KbGroupGrant, KbMember, KbRole, KnowledgeBase } from "@chipmunk/sdk";
import { DeleteOutlined, EditOutlined, PlusOutlined, UploadOutlined } from "@ant-design/icons";
import { Breadcrumb, Button, Card, Flex, Form, Input, Modal, Popconfirm, Select, Space, Table, Tabs, Typography, Upload } from "antd";
import { useState } from "react";
import { api, get, post } from "../api";
import { ChipmunkEmpty, ErrorAlert, Loading, PageHeader, RoleTag, roleOptions, useUi, when } from "../components/common";
import { useLoad } from "../hooks";
import { t } from "../i18n";
import { Link, navigate, useLocation } from "../router";
import { useUser } from "../session";

const enc = encodeURIComponent;

export function KbDetail({ slug }: { slug: string }) {
  const { query } = useLocation();
  const kb = useLoad(() => get<{ kb: KnowledgeBase }>(`/kbs/${enc(slug)}`).then((r) => r.kb), [slug]);
  const k = kb.data;
  const manager = k?.access === "manager";
  const tab = query.get("tab") ?? "docs";

  return (
    <>
      <PageHeader
        crumbs={<Breadcrumb items={[{ title: <Link to="/kbs">{t("Knowledge bases")}</Link> }, { title: k?.name ?? slug }]} />}
        title={k?.name ?? slug}
        sub={k && <Space size={8}><Typography.Text code>{k.slug}</Typography.Text>{k.description}<RoleTag role={k.access} /></Space>} />
      <ErrorAlert error={kb.error} />
      <Loading ready={kb.ready}>
        {k && (
          <Card styles={{ body: { paddingTop: 4 } }}>
            <Tabs activeKey={tab} onChange={(v) => navigate(`/kb/${slug}${v === "docs" ? "" : `?tab=${v}`}`, { replace: true })}
              items={[
                { key: "docs", label: t("Documents"), children: <Docs kb={k} /> },
                ...(manager ? [
                  { key: "members", label: t("Members and access"), children: <Access kb={k} /> },
                  { key: "settings", label: t("Settings"), children: <KbSettings kb={k} onSaved={kb.reload} /> },
                ] : []),
              ]} />
          </Card>
        )}
      </Loading>
    </>
  );
}

function Docs({ kb }: { kb: KnowledgeBase }) {
  const docs = useLoad(() => get<{ docs: DocumentSummary[] }>(`/kbs/${enc(kb.slug)}/docs`).then((r) => r.docs), [kb.slug]);
  const [writing, setWriting] = useState(false);
  const [filter, setFilter] = useState("");
  const ui = useUi();
  const canEdit = kb.access !== "reader";

  const remove = async (d: DocumentSummary) => {
    try {
      await api("DELETE", `/docs/${d.id}`);
      ui.ok(t("Deleted"));
      docs.reload();
    } catch (e) {
      ui.fail(e);
    }
  };

  const shown = (docs.data ?? []).filter((d) => !filter || d.title.toLowerCase().includes(filter.toLowerCase()));
  return (
    <>
      <Flex justify="space-between" gap={12} wrap style={{ marginBottom: 12 }}>
        <Input.Search placeholder={t("Filter by title")} allowClear style={{ maxWidth: 280 }} onChange={(e) => setFilter(e.target.value)} />
        {canEdit && (
          <Space>
            <Upload multiple showUploadList={false} accept=".md,.markdown,.txt"
              customRequest={async ({ file, onSuccess, onError }) => {
                const form = new FormData();
                form.set("file", file as File);
                try {
                  await api("POST", `/kbs/${enc(kb.slug)}/docs`, form);
                  onSuccess?.({});
                  ui.ok(t("Uploaded {name}", { name: (file as File).name }));
                  docs.reload();
                } catch (e) {
                  ui.fail(e);
                  onError?.(e as Error);
                }
              }}>
              <Button icon={<UploadOutlined />}>{t("Upload .md / .txt")}</Button>
            </Upload>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setWriting(true)}>{t("New note")}</Button>
          </Space>
        )}
      </Flex>
      <ErrorAlert error={docs.error} />
      <Table<DocumentSummary> rowKey="id" loading={!docs.ready} dataSource={shown} pagination={{ pageSize: 20, hideOnSinglePage: true }}
        locale={{ emptyText: <ChipmunkEmpty title={t("No documents yet")}>{canEdit ? t("Upload Markdown files or write a note. [[Links]] between notes build the graph.") : t("Editors have not added anything here yet.")}</ChipmunkEmpty> }}
        columns={[
          { title: t("Title"), dataIndex: "title", render: (v, d) => <Link to={`/doc/${d.id}`}><b>{v}</b></Link> },
          { title: t("File"), dataIndex: "filename", width: 220, ellipsis: true, render: (v) => v ?? <Typography.Text type="secondary">—</Typography.Text> },
          { title: t("Author"), dataIndex: "createdBy", width: 130, render: (v) => (v ? `@${v}` : "—") },
          { title: t("Updated"), dataIndex: "updatedAt", width: 130, render: (v) => when(v) },
          ...(canEdit ? [{
            title: "", key: "actions", width: 60, render: (_: unknown, d: DocumentSummary) => (
              <Popconfirm title={t("Delete “{title}”? This cannot be undone.", { title: d.title })} okButtonProps={{ danger: true }} onConfirm={() => remove(d)}>
                <Button type="text" danger icon={<DeleteOutlined />} aria-label={t("Delete")} />
              </Popconfirm>
            ),
          }] : []),
        ]} />
      {writing && <NoteEditor kbSlug={kb.slug} onClose={() => setWriting(false)} onSaved={(d) => navigate(`/doc/${d.id}`)} />}
    </>
  );
}

/** Write a new note, or change one. */
export function NoteEditor({ kbSlug, doc, onClose, onSaved }: { kbSlug?: string; doc?: DocumentFull; onClose: () => void; onSaved: (d: { id: string }) => void }) {
  const [form] = Form.useForm();
  const [busy, setBusy] = useState(false);
  const ui = useUi();
  const submit = async (v: { title?: string; content: string }) => {
    setBusy(true);
    try {
      const saved = doc
        ? (await api<{ doc: DocumentFull }>("PUT", `/docs/${doc.id}`, v)).doc
        : (await post<{ doc: DocumentSummary }>(`/kbs/${enc(kbSlug!)}/docs`, v)).doc;
      ui.ok(t("Saved"));
      onSaved(saved);
      onClose();
    } catch (e) {
      ui.fail(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open width={880} title={doc ? t("Edit note") : t("New note")} onCancel={onClose} onOk={() => form.submit()} okText={t("Save")} confirmLoading={busy} destroyOnHidden maskClosable={false}>
      <Form form={form} layout="vertical" onFinish={submit} initialValues={{ title: doc?.title ?? "", content: doc?.content ?? "" }} style={{ marginTop: 16 }}>
        <Form.Item name="title" label={t("Title")} extra={t("Leave empty to use the first # heading")} rules={[{ max: 200 }]}><Input /></Form.Item>
        <Form.Item name="content" label={t("Markdown")} rules={[{ required: true }]}>
          <Input.TextArea autoSize={{ minRows: 14, maxRows: 28 }} style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 13 }}
            placeholder={"# 标题\n\n正文，用 [[另一篇笔记]] 链接。"} />
        </Form.Item>
      </Form>
    </Modal>
  );
}

/** People and groups with a role on this knowledge base. */
function Access({ kb }: { kb: KnowledgeBase }) {
  const access = useLoad(() => get<{ members: KbMember[]; groups: KbGroupGrant[] }>(`/kbs/${enc(kb.slug)}/members`), [kb.slug]);
  const dir = useLoad(() => get<{ users: DirectoryUser[]; groups: { id: string; name: string; memberCount: number }[] }>("/directory"), []);
  const [adding, setAdding] = useState<"user" | "group" | null>(null);
  const ui = useUi();
  const me = useUser();

  const setUser = async (userId: string, role: KbRole | null) => {
    try {
      await api("PUT", `/kbs/${enc(kb.slug)}/members`, { userId, role });
      access.reload();
    } catch (e) {
      ui.fail(e);
    }
  };
  const setGroup = async (groupId: string, role: KbRole | null) => {
    try {
      await api("PUT", `/kbs/${enc(kb.slug)}/groups`, { groupId, role });
      access.reload();
    } catch (e) {
      ui.fail(e);
    }
  };

  const a = access.data;
  return (
    <>
      <Typography.Paragraph type="secondary">
        {t("Readers can read; editors can also add and change documents; managers can also manage members and settings. Someone in several groups gets the highest role. Admins can do everything everywhere.")}
      </Typography.Paragraph>
      <ErrorAlert error={access.error} />
      <Flex justify="space-between" align="center" style={{ margin: "8px 0" }}>
        <Typography.Title level={5} style={{ margin: 0 }}>{t("Groups")}</Typography.Title>
        <Button icon={<PlusOutlined />} onClick={() => setAdding("group")}>{t("Add group")}</Button>
      </Flex>
      <Table<KbGroupGrant> rowKey="groupId" size="middle" loading={!access.ready} dataSource={a?.groups ?? []} pagination={false}
        locale={{ emptyText: t("No groups have access") }}
        columns={[
          { title: t("Group"), dataIndex: "name" },
          { title: t("Members"), dataIndex: "memberCount", width: 100 },
          { title: t("Role"), dataIndex: "role", width: 180, render: (r, g) => <Select size="small" style={{ width: 140 }} value={r} options={roleOptions()} onChange={(v) => setGroup(g.groupId, v)} /> },
          { title: "", key: "x", width: 90, render: (_, g) => <Button type="link" danger onClick={() => setGroup(g.groupId, null)}>{t("Remove")}</Button> },
        ]} />
      <Flex justify="space-between" align="center" style={{ margin: "24px 0 8px" }}>
        <Typography.Title level={5} style={{ margin: 0 }}>{t("People")}</Typography.Title>
        <Button icon={<PlusOutlined />} onClick={() => setAdding("user")}>{t("Add person")}</Button>
      </Flex>
      <Table<KbMember> rowKey="userId" size="middle" loading={!access.ready} dataSource={a?.members ?? []} pagination={false}
        locale={{ emptyText: t("No one has been added by name") }}
        columns={[
          { title: t("Name"), dataIndex: "displayName", render: (v, m) => <>{v} <Typography.Text type="secondary">@{m.username}</Typography.Text></> },
          { title: t("Role"), dataIndex: "role", width: 180, render: (r, m) => <Select size="small" style={{ width: 140 }} value={r} options={roleOptions()} onChange={(v) => setUser(m.userId, v)} /> },
          {
            title: "", key: "x", width: 90, render: (_, m) => (
              <Popconfirm title={m.userId === me.id ? t("Remove yourself? You may lose access to this page.") : t("Remove from this knowledge base?")} onConfirm={() => setUser(m.userId, null)}>
                <Button type="link" danger>{t("Remove")}</Button>
              </Popconfirm>
            ),
          },
        ]} />
      {adding && (
        <AddAccess kind={adding} onClose={() => setAdding(null)}
          options={adding === "user"
            ? (dir.data?.users ?? []).filter((u) => !a?.members.some((m) => m.userId === u.id)).map((u) => ({ value: u.id, label: `${u.displayName} (@${u.username})` }))
            : (dir.data?.groups ?? []).filter((g) => !a?.groups.some((x) => x.groupId === g.id)).map((g) => ({ value: g.id, label: `${g.name} · ${t("{n} members", { n: g.memberCount })}` }))}
          onAdd={(id, role) => (adding === "user" ? setUser(id, role) : setGroup(id, role))} />
      )}
    </>
  );
}

function AddAccess({ kind, options, onAdd, onClose }: {
  kind: "user" | "group"; options: { value: string; label: string }[]; onAdd: (id: string, role: KbRole) => Promise<void>; onClose: () => void;
}) {
  const [form] = Form.useForm();
  return (
    <Modal open title={kind === "user" ? t("Add person") : t("Add group")} onCancel={onClose} onOk={() => form.submit()} okText={t("Add")} destroyOnHidden>
      <Form form={form} layout="vertical" initialValues={{ role: "reader" }} style={{ marginTop: 16 }}
        onFinish={async (v: { id: string; role: KbRole }) => { await onAdd(v.id, v.role); onClose(); }}>
        <Form.Item name="id" label={kind === "user" ? t("Person") : t("Group")} rules={[{ required: true }]}>
          <Select showSearch optionFilterProp="label" options={options} placeholder={t("Search by name")}
            notFoundContent={kind === "group" ? t("No groups to add. Admins create groups under Members and groups.") : t("Everyone is already here")} />
        </Form.Item>
        <Form.Item name="role" label={t("Role")}><Select options={roleOptions()} /></Form.Item>
      </Form>
    </Modal>
  );
}

function KbSettings({ kb, onSaved }: { kb: KnowledgeBase; onSaved: () => void }) {
  const user = useUser();
  const ui = useUi();
  const [busy, setBusy] = useState(false);
  const save = async (v: { name: string; description: string }) => {
    setBusy(true);
    try {
      await api("PATCH", `/kbs/${enc(kb.slug)}`, v);
      ui.ok(t("Saved"));
      onSaved();
    } catch (e) {
      ui.fail(e);
    } finally {
      setBusy(false);
    }
  };
  const remove = () => ui.modal.confirm({
    title: t("Delete “{name}”?", { name: kb.name }),
    content: t("All {n} documents in it are deleted too. This cannot be undone.", { n: kb.docCount }),
    okText: t("Delete"), okButtonProps: { danger: true },
    onOk: async () => {
      try {
        await api("DELETE", `/kbs/${enc(kb.slug)}`);
        ui.ok(t("Deleted"));
        navigate("/kbs");
      } catch (e) {
        ui.fail(e);
      }
    },
  });
  return (
    <div style={{ maxWidth: 560 }}>
      <Form layout="vertical" initialValues={{ name: kb.name, description: kb.description }} onFinish={save}>
        <Form.Item label={t("Slug")} extra={t("The slug cannot be changed; links and agents use it.")}><Input value={kb.slug} disabled /></Form.Item>
        <Form.Item name="name" label={t("Name")} rules={[{ required: true, max: 80 }]}><Input /></Form.Item>
        <Form.Item name="description" label={t("Description")} rules={[{ max: 500 }]}><Input.TextArea rows={3} /></Form.Item>
        <Button type="primary" htmlType="submit" icon={<EditOutlined />} loading={busy}>{t("Save")}</Button>
      </Form>
      {user.role === "admin" && (
        <Card size="small" title={t("Danger zone")} style={{ marginTop: 32, borderColor: "var(--ant-color-error-border, #ffccc7)" }}>
          <Flex justify="space-between" align="center" gap={12}>
            <Typography.Text type="secondary">{t("Delete this knowledge base and every document in it.")}</Typography.Text>
            <Button danger onClick={remove}>{t("Delete knowledge base")}</Button>
          </Flex>
        </Card>
      )}
    </div>
  );
}
