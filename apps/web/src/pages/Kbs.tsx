import type { KnowledgeBase } from "@chipmunk/sdk";
import { PlusOutlined } from "@ant-design/icons";
import { Button, Card, Form, Input, Modal, Table, Typography } from "antd";
import { useState } from "react";
import { get, post } from "../api";
import { ChipmunkEmpty, ErrorAlert, Loading, PageHeader, RoleTag, useUi } from "../components/common";
import { useLoad } from "../hooks";
import { t } from "../i18n";
import { Link, navigate, useLocation } from "../router";
import { useUser } from "../session";

export function Kbs() {
  const user = useUser();
  const { query } = useLocation();
  const kbs = useLoad(() => get<{ kbs: KnowledgeBase[] }>("/kbs").then((r) => r.kbs), []);
  const [creating, setCreating] = useState(query.get("new") === "1");
  const admin = user.role === "admin";

  return (
    <>
      <PageHeader title={t("Knowledge bases")}
        sub={admin ? t("Each knowledge base has its own members. Give people or groups a role on its Members tab.") : t("The knowledge bases you have been given access to.")}
        extra={admin && <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>{t("New knowledge base")}</Button>} />
      <ErrorAlert error={kbs.error} />
      <Loading ready={kbs.ready}>
        <Card styles={{ body: { padding: 0 } }}>
          <Table<KnowledgeBase> rowKey="id" dataSource={kbs.data ?? []} pagination={false}
            locale={{ emptyText: <ChipmunkEmpty title={t("No knowledge bases yet")}>{admin ? t("Create one, then choose who may read or edit it.") : t("Ask an administrator or a knowledge base manager to add you.")}</ChipmunkEmpty> }}
            onRow={(k) => ({ onClick: () => navigate(`/kb/${k.slug}`), style: { cursor: "pointer" } })}
            columns={[
              { title: t("Name"), dataIndex: "name", render: (v, k) => <Link to={`/kb/${k.slug}`} onClick={(e) => e.stopPropagation()}><b>{v}</b></Link> },
              { title: t("Slug"), dataIndex: "slug", render: (v) => <Typography.Text code>{v}</Typography.Text> },
              { title: t("Description"), dataIndex: "description", ellipsis: true, render: (v) => v || <Typography.Text type="secondary">—</Typography.Text> },
              { title: t("Documents"), dataIndex: "docCount", width: 100, align: "right" },
              { title: t("My role"), dataIndex: "access", width: 110, render: (r) => <RoleTag role={r} /> },
              { title: t("Created"), dataIndex: "createdAt", width: 130, render: (v) => new Date(v).toLocaleDateString() },
            ]} />
        </Card>
      </Loading>
      {creating && <NewKb onClose={() => setCreating(false)} />}
    </>
  );
}

function NewKb({ onClose }: { onClose: () => void }) {
  const [form] = Form.useForm();
  const [busy, setBusy] = useState(false);
  const ui = useUi();
  const submit = async (v: { name: string; slug: string; description?: string }) => {
    setBusy(true);
    try {
      const { kb } = await post<{ kb: KnowledgeBase }>("/kbs", v);
      ui.ok(t("Created"));
      navigate(`/kb/${kb.slug}`);
    } catch (e) {
      ui.fail(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open title={t("New knowledge base")} onCancel={onClose} onOk={() => form.submit()} okText={t("Create")} confirmLoading={busy} destroyOnHidden>
      <Form form={form} layout="vertical" onFinish={submit} requiredMark={false} style={{ marginTop: 16 }}>
        <Form.Item name="name" label={t("Name")} rules={[{ required: true, max: 80 }]}><Input autoFocus placeholder={t("e.g. Operations handbook")} /></Form.Item>
        <Form.Item name="slug" label={t("Slug")} extra={t("Lowercase letters, digits and -, used in links and the CLI: chipmunk search --kb <slug>")}
          rules={[{ required: true, pattern: /^[a-z0-9][a-z0-9-]{0,47}$/, message: t("Lowercase letters, digits and -") }]}>
          <Input placeholder="ops" />
        </Form.Item>
        <Form.Item name="description" label={t("Description")} rules={[{ max: 500 }]}><Input.TextArea rows={3} /></Form.Item>
      </Form>
    </Modal>
  );
}
