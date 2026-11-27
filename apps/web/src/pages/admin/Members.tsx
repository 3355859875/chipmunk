import type { DirectoryUser, Group, Role, User } from "@chipmunk/sdk";
import { PlusOutlined } from "@ant-design/icons";
import { Button, Card, Drawer, Flex, Form, Input, Modal, Popconfirm, Radio, Select, Switch, Table, Tabs, Tag, Typography } from "antd";
import { useState } from "react";
import { api, get, post } from "../../api";
import { ErrorAlert, PageHeader, useUi } from "../../components/common";
import { useLoad } from "../../hooks";
import { t } from "../../i18n";
import { navigate, useLocation } from "../../router";
import { useUser } from "../../session";

/** Admins: accounts, and groups (departments) that knowledge bases can be shared with. */
export function Members() {
  const { query } = useLocation();
  const tab = query.get("tab") ?? "users";
  return (
    <>
      <PageHeader title={t("Members and groups")} sub={t("Accounts are created here; there is no self sign-up. Put people in groups, then give a group a role on a knowledge base.")} />
      <Card styles={{ body: { paddingTop: 4 } }}>
        <Tabs activeKey={tab} onChange={(v) => navigate(`/admin/members${v === "users" ? "" : `?tab=${v}`}`, { replace: true })}
          items={[
            { key: "users", label: t("Users"), children: <Users /> },
            { key: "groups", label: t("Groups"), children: <Groups /> },
          ]} />
      </Card>
    </>
  );
}

function Users() {
  const users = useLoad(() => get<{ users: User[] }>("/users").then((r) => r.users), []);
  const [editing, setEditing] = useState<User | "new" | null>(null);
  const [filter, setFilter] = useState("");
  const shown = (users.data ?? []).filter((u) => !filter || `${u.username} ${u.displayName}`.toLowerCase().includes(filter.toLowerCase()));
  return (
    <>
      <Flex justify="space-between" gap={12} style={{ marginBottom: 12 }}>
        <Input.Search placeholder={t("Filter by name")} allowClear style={{ maxWidth: 280 }} onChange={(e) => setFilter(e.target.value)} />
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing("new")}>{t("New user")}</Button>
      </Flex>
      <ErrorAlert error={users.error} />
      <Table<User> rowKey="id" loading={!users.ready} dataSource={shown} pagination={{ pageSize: 20, hideOnSinglePage: true }}
        columns={[
          { title: t("Name"), dataIndex: "displayName", render: (v, u) => <><b>{v}</b> <Typography.Text type="secondary">@{u.username}</Typography.Text></> },
          { title: t("Role"), dataIndex: "role", width: 110, render: (r: Role) => (r === "admin" ? <Tag color="volcano">{t("Admin")}</Tag> : <Tag>{t("Member")}</Tag>) },
          { title: t("Status"), dataIndex: "disabled", width: 100, render: (d) => (d ? <Tag color="default">{t("Disabled")}</Tag> : <Tag color="success">{t("Active")}</Tag>) },
          { title: t("Created"), dataIndex: "createdAt", width: 130, render: (v) => new Date(v).toLocaleDateString() },
          { title: "", key: "x", width: 80, render: (_, u) => <Button type="link" onClick={() => setEditing(u)}>{t("Edit")}</Button> },
        ]} />
      {editing && <UserForm user={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); users.reload(); }} />}
    </>
  );
}

function UserForm({ user, onClose, onSaved }: { user: User | null; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm();
  const [busy, setBusy] = useState(false);
  const me = useUser();
  const ui = useUi();
  const submit = async (v: { username: string; displayName: string; password?: string; role: Role; disabled?: boolean }) => {
    setBusy(true);
    try {
      if (user) {
        const patch: Record<string, unknown> = { displayName: v.displayName, role: v.role, disabled: v.disabled };
        if (v.password) patch.password = v.password;
        await api("PATCH", `/users/${user.id}`, patch);
      } else {
        await post("/users", v);
      }
      ui.ok(t("Saved"));
      onSaved();
    } catch (e) {
      ui.fail(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open title={user ? t("Edit {name}", { name: `@${user.username}` }) : t("New user")} onCancel={onClose} onOk={() => form.submit()} okText={t("Save")} confirmLoading={busy} destroyOnHidden>
      <Form form={form} layout="vertical" onFinish={submit} requiredMark={false} style={{ marginTop: 16 }}
        initialValues={user ? { displayName: user.displayName, role: user.role, disabled: user.disabled } : { role: "member" }}>
        {!user && (
          <Form.Item name="username" label={t("Username")} extra={t("Letters, digits, . _ -")} rules={[{ required: true, pattern: /^[A-Za-z0-9_.-]{2,32}$/, message: t("2–32 letters, digits, . _ -") }]}>
            <Input autoFocus autoComplete="off" />
          </Form.Item>
        )}
        <Form.Item name="displayName" label={t("Display name")} rules={[{ required: !!user, max: 64 }]}><Input /></Form.Item>
        <Form.Item name="password" label={user ? t("Reset password") : t("Password")} extra={user ? t("Leave empty to keep it. Resetting signs them out everywhere.") : t("At least 8 characters")}
          rules={[{ required: !user, min: 8 }]}>
          <Input.Password autoComplete="new-password" />
        </Form.Item>
        <Form.Item name="role" label={t("Role")} extra={t("Admins manage accounts, groups and every knowledge base.")}>
          <Radio.Group options={[{ value: "member", label: t("Member") }, { value: "admin", label: t("Admin") }]} />
        </Form.Item>
        {user && (
          <Form.Item name="disabled" label={t("Disabled")} valuePropName="checked" extra={t("A disabled account cannot sign in, and its API keys stop working.")}>
            <Switch disabled={user.id === me.id} />
          </Form.Item>
        )}
      </Form>
    </Modal>
  );
}

function Groups() {
  const groups = useLoad(() => get<{ groups: Group[] }>("/groups").then((r) => r.groups), []);
  const [editing, setEditing] = useState<Group | "new" | null>(null);
  const [open, setOpen] = useState<Group | null>(null);
  const ui = useUi();
  const remove = async (g: Group) => {
    try {
      await api("DELETE", `/groups/${g.id}`);
      ui.ok(t("Deleted"));
      groups.reload();
    } catch (e) {
      ui.fail(e);
    }
  };
  return (
    <>
      <Flex justify="space-between" gap={12} style={{ marginBottom: 12 }}>
        <Typography.Text type="secondary">{t("A group is usually a department or a team. Its members get the roles given to the group.")}</Typography.Text>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing("new")}>{t("New group")}</Button>
      </Flex>
      <ErrorAlert error={groups.error} />
      <Table<Group> rowKey="id" loading={!groups.ready} dataSource={groups.data ?? []} pagination={false}
        locale={{ emptyText: t("No groups yet") }}
        columns={[
          { title: t("Group"), dataIndex: "name", render: (v, g) => <a onClick={() => setOpen(g)}><b>{v}</b></a> },
          { title: t("Description"), dataIndex: "description", ellipsis: true },
          { title: t("Members"), dataIndex: "memberCount", width: 100 },
          {
            title: "", key: "x", width: 200, render: (_, g) => (
              <Flex gap={4}>
                <Button type="link" onClick={() => setOpen(g)}>{t("Members")}</Button>
                <Button type="link" onClick={() => setEditing(g)}>{t("Edit")}</Button>
                <Popconfirm title={t("Delete “{name}”? Its roles on knowledge bases go too.", { name: g.name })} okButtonProps={{ danger: true }} onConfirm={() => remove(g)}>
                  <Button type="link" danger>{t("Delete")}</Button>
                </Popconfirm>
              </Flex>
            ),
          },
        ]} />
      {editing && <GroupForm group={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); groups.reload(); }} />}
      {open && <GroupMembers group={open} onClose={() => { setOpen(null); groups.reload(); }} />}
    </>
  );
}

function GroupForm({ group, onClose, onSaved }: { group: Group | null; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm();
  const [busy, setBusy] = useState(false);
  const ui = useUi();
  const submit = async (v: { name: string; description?: string }) => {
    setBusy(true);
    try {
      if (group) await api("PATCH", `/groups/${group.id}`, v);
      else await post("/groups", v);
      ui.ok(t("Saved"));
      onSaved();
    } catch (e) {
      ui.fail(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open title={group ? t("Edit group") : t("New group")} onCancel={onClose} onOk={() => form.submit()} okText={t("Save")} confirmLoading={busy} destroyOnHidden>
      <Form form={form} layout="vertical" onFinish={submit} requiredMark={false} initialValues={group ?? {}} style={{ marginTop: 16 }}>
        <Form.Item name="name" label={t("Name")} rules={[{ required: true, max: 64 }]}><Input autoFocus placeholder={t("e.g. Operations")} /></Form.Item>
        <Form.Item name="description" label={t("Description")} rules={[{ max: 500 }]}><Input.TextArea rows={2} /></Form.Item>
      </Form>
    </Modal>
  );
}

function GroupMembers({ group, onClose }: { group: Group; onClose: () => void }) {
  const members = useLoad(() => get<{ members: DirectoryUser[] }>(`/groups/${group.id}/members`).then((r) => r.members), [group.id]);
  const dir = useLoad(() => get<{ users: DirectoryUser[] }>("/directory").then((r) => r.users), []);
  const [pick, setPick] = useState<string[]>([]);
  const ui = useUi();
  const add = async () => {
    try {
      for (const id of pick) await api("PUT", `/groups/${group.id}/members/${id}`);
      setPick([]);
      members.reload();
    } catch (e) {
      ui.fail(e);
    }
  };
  const remove = async (id: string) => {
    try {
      await api("DELETE", `/groups/${group.id}/members/${id}`);
      members.reload();
    } catch (e) {
      ui.fail(e);
    }
  };
  const inGroup = new Set(members.data?.map((m) => m.id));
  return (
    <Drawer open width={520} title={group.name} onClose={onClose}>
      <Flex gap={8} style={{ marginBottom: 16 }}>
        <Select mode="multiple" style={{ flex: 1 }} value={pick} onChange={setPick} placeholder={t("Add people")} optionFilterProp="label"
          options={(dir.data ?? []).filter((u) => !inGroup.has(u.id)).map((u) => ({ value: u.id, label: `${u.displayName} (@${u.username})` }))} />
        <Button type="primary" disabled={!pick.length} onClick={add}>{t("Add")}</Button>
      </Flex>
      <Table<DirectoryUser> rowKey="id" size="small" loading={!members.ready} dataSource={members.data ?? []} pagination={false}
        locale={{ emptyText: t("No one in this group yet") }}
        columns={[
          { title: t("Name"), dataIndex: "displayName", render: (v, u) => <>{v} <Typography.Text type="secondary">@{u.username}</Typography.Text></> },
          { title: "", key: "x", width: 80, render: (_, u) => <Button type="link" danger onClick={() => remove(u.id)}>{t("Remove")}</Button> },
        ]} />
    </Drawer>
  );
}
