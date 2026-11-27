import type { ApiKeyInfo, IssuedKey, KnowledgeBase } from "@chipmunk/sdk";
import { KeyOutlined, PlusOutlined } from "@ant-design/icons";
import { Alert, Button, Card, Col, Form, Input, Modal, Popconfirm, Radio, Row, Select, Space, Steps, Table, Tag, Typography } from "antd";
import { useState } from "react";
import { api, get, post } from "../api";
import { ErrorAlert, Loading, PageHeader, useUi, when } from "../components/common";
import { useLoad } from "../hooks";
import { t } from "../i18n";

const isExpired = (k: ApiKeyInfo) => !!k.expiresAt && Date.parse(k.expiresAt) <= Date.now();

function KeyState({ k }: { k: ApiKeyInfo }) {
  if (k.revokedAt) return <Tag>{t("Revoked")}</Tag>;
  if (isExpired(k)) return <Tag color="error">{t("Expired")}</Tag>;
  return <Tag color="success">{t("Active")}</Tag>;
}

const Cmd = ({ children }: { children: string }) => (
  <Typography.Paragraph copyable={{ text: children }} style={{ margin: "6px 0 0" }}>
    <code style={{ fontSize: 12.5 }}>{children}</code>
  </Typography.Paragraph>
);

/** Agent access: the user's API keys, and how to connect an agent. */
export function Agents() {
  const keys = useLoad(() => get<{ keys: ApiKeyInfo[] }>("/keys").then((r) => r.keys), []);
  const [creating, setCreating] = useState(false);
  const [issued, setIssued] = useState<IssuedKey | null>(null);
  const [showRevoked, setShowRevoked] = useState(false);
  const ui = useUi();
  const server = location.origin;

  const revoke = async (k: ApiKeyInfo) => {
    try {
      await api("DELETE", `/keys/${k.id}`);
      ui.ok(t("Revoked"));
      keys.reload();
    } catch (e) {
      ui.fail(e);
    }
  };

  const list = (keys.data ?? []).filter((k) => showRevoked || !k.revokedAt);
  return (
    <>
      <PageHeader title={t("Agent access")}
        sub={t("Agents such as Claude Code and Codex search this knowledge base with the chipmunk CLI and an API key. Each key can only do what you can, and can be narrowed further.")}
        extra={<Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>{t("New API key")}</Button>} />
      <ErrorAlert error={keys.error} />
      <Row gutter={[16, 16]}>
        <Col xs={24} xl={15}>
          <Card title={t("My API keys")} extra={<Radio.Group size="small" value={showRevoked} onChange={(e) => setShowRevoked(e.target.value)}
            options={[{ value: false, label: t("In use") }, { value: true, label: t("All") }]} optionType="button" />}
            styles={{ body: { padding: 0 } }}>
            <Loading ready={keys.ready}>
              <Table<ApiKeyInfo> rowKey="id" dataSource={list} pagination={false} scroll={{ x: 720 }}
                locale={{ emptyText: t("No keys yet. Run chipmunk login, or create one here.") }}
                columns={[
                  { title: t("Name"), dataIndex: "name", render: (v, k) => <><b>{v}</b><div><Typography.Text type="secondary" style={{ fontFamily: "ui-monospace, monospace", fontSize: 12 }}>{k.preview}…</Typography.Text></div></> },
                  { title: t("Access"), dataIndex: "scope", width: 90, render: (s) => (s === "write" ? <Tag color="blue">{t("read + write")}</Tag> : <Tag>{t("read only")}</Tag>) },
                  { title: t("Knowledge bases"), dataIndex: "kbs", render: (kbs: ApiKeyInfo["kbs"]) => (kbs ? kbs.map((k) => <Tag key={k.id}>{k.name}</Tag>) : <Typography.Text type="secondary">{t("All you can read")}</Typography.Text>) },
                  { title: t("Expires"), dataIndex: "expiresAt", width: 110, render: (v) => (v ? new Date(v).toLocaleDateString() : <Typography.Text type="secondary">{t("Never")}</Typography.Text>) },
                  { title: t("Last used"), dataIndex: "lastUsedAt", width: 110, render: (v) => when(v) },
                  { title: t("Status"), key: "state", width: 90, render: (_, k) => <KeyState k={k} /> },
                  {
                    title: "", key: "x", width: 80, render: (_, k) => !k.revokedAt && (
                      <Popconfirm title={t("Revoke “{name}”? Agents using it stop working at once.", { name: k.name })} okButtonProps={{ danger: true }} onConfirm={() => revoke(k)}>
                        <Button type="link" danger>{t("Revoke")}</Button>
                      </Popconfirm>
                    ),
                  },
                ]} />
            </Loading>
          </Card>
        </Col>
        <Col xs={24} xl={9}>
          <Card title={t("Connect an agent")}>
            <Steps direction="vertical" size="small" current={-1} items={[
              { title: t("Sign the CLI in"), description: <>{t("Opens your browser to approve. Add --kb and --expires to narrow the key, or --device on a machine with no browser.")}<Cmd>{`chipmunk login --server ${server}`}</Cmd></> },
              { title: t("Install the Skill"), description: <>{t("Puts SKILL.md into Claude Code, Codex and ~/.agents, telling agents to search before guessing and cite what they found.")}<Cmd>chipmunk skill install</Cmd></> },
              { title: t("Try what the agent will run"), description: <Cmd>{`chipmunk search "巡检规程" --json`}</Cmd> },
            ]} />
          </Card>
        </Col>
      </Row>
      {creating && <NewKey onClose={() => setCreating(false)} onIssued={(k) => { setCreating(false); setIssued(k); keys.reload(); }} />}
      {issued && (
        <Modal open title={t("Your new API key")} onCancel={() => setIssued(null)} footer={<Button type="primary" onClick={() => setIssued(null)}>{t("Done")}</Button>}>
          <Alert type="warning" showIcon title={t("Copy it now. It is shown only once; Chipmunk keeps only a hash.")} style={{ marginBottom: 16 }} />
          <Typography.Paragraph copyable code style={{ wordBreak: "break-all" }}>{issued.key}</Typography.Paragraph>
          <Typography.Text type="secondary">{t("Use it as CHIPMUNK_API_KEY, or in an Authorization: Bearer header.")}</Typography.Text>
        </Modal>
      )}
    </>
  );
}

function NewKey({ onClose, onIssued }: { onClose: () => void; onIssued: (k: IssuedKey) => void }) {
  const [form] = Form.useForm();
  const [busy, setBusy] = useState(false);
  const kbs = useLoad(() => get<{ kbs: KnowledgeBase[] }>("/kbs").then((r) => r.kbs), []);
  const ui = useUi();
  const submit = async (v: { name: string; scope: "read" | "write"; limit: "all" | "some"; kbs?: string[]; ttlDays: number }) => {
    setBusy(true);
    try {
      onIssued(await post<IssuedKey>("/keys", { name: v.name, scope: v.scope, kbs: v.limit === "some" ? v.kbs : null, ttlDays: v.ttlDays || null }));
    } catch (e) {
      ui.fail(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open title={<Space><KeyOutlined />{t("New API key")}</Space>} onCancel={onClose} onOk={() => form.submit()} okText={t("Create")} confirmLoading={busy} destroyOnHidden>
      <Form form={form} layout="vertical" onFinish={submit} requiredMark={false} style={{ marginTop: 16 }}
        initialValues={{ scope: "read", limit: "all", ttlDays: 90 }}>
        <Form.Item name="name" label={t("Name")} extra={t("Where it will be used, e.g. the machine or the agent")} rules={[{ required: true, max: 80 }]}>
          <Input autoFocus placeholder="build-server (codex)" />
        </Form.Item>
        <Form.Item name="scope" label={t("Access")}>
          <Radio.Group options={[{ value: "read", label: t("Read only") }, { value: "write", label: t("Read and add documents") }]} />
        </Form.Item>
        <Form.Item name="limit" label={t("Knowledge bases")}>
          <Radio.Group options={[{ value: "all", label: t("All you can read") }, { value: "some", label: t("Only these") }]} />
        </Form.Item>
        <Form.Item noStyle shouldUpdate={(a, b) => a.limit !== b.limit}>
          {({ getFieldValue }) => getFieldValue("limit") === "some" && (
            <Form.Item name="kbs" rules={[{ required: true, message: t("Pick at least one") }]}>
              <Select mode="multiple" loading={!kbs.ready} placeholder={t("Pick knowledge bases")}
                options={(kbs.data ?? []).map((k) => ({ value: k.slug, label: k.name }))} />
            </Form.Item>
          )}
        </Form.Item>
        <Form.Item name="ttlDays" label={t("Expires")}>
          <Select options={[
            { value: 30, label: t("In {n} days", { n: 30 }) }, { value: 90, label: t("In {n} days", { n: 90 }) },
            { value: 180, label: t("In {n} days", { n: 180 }) }, { value: 365, label: t("In {n} days", { n: 365 }) },
            { value: 0, label: t("Never") },
          ]} />
        </Form.Item>
      </Form>
    </Modal>
  );
}
