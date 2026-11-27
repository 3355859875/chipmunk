import { Button, Card, Col, Descriptions, Form, Input, Row, Segmented, Switch, Tag } from "antd";
import { useState } from "react";
import { post } from "../api";
import { PageHeader, useUi } from "../components/common";
import { t } from "../i18n";
import { type Lang, type Theme, setPrefs, usePrefs } from "../prefs";
import { useUser } from "../session";

/** The signed-in person's own account and preferences. */
export function Settings() {
  const user = useUser();
  const prefs = usePrefs();
  const ui = useUi();
  const [form] = Form.useForm();
  const [busy, setBusy] = useState(false);

  const change = async (v: { current: string; next: string }) => {
    setBusy(true);
    try {
      await post("/me/password", v);
      ui.ok(t("Password changed. Other browsers have been signed out."));
      form.resetFields();
    } catch (e) {
      ui.fail(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader title={t("Account settings")} sub={t("Your account, password and how this site looks in this browser.")} />
      <Row gutter={[16, 16]}>
        <Col xs={24} lg={12}>
          <Card title={t("Account")}>
            <Descriptions column={1} items={[
              { key: "u", label: t("Username"), children: `@${user.username}` },
              { key: "n", label: t("Display name"), children: user.displayName },
              { key: "r", label: t("Role"), children: user.role === "admin" ? <Tag color="volcano">{t("Admin")}</Tag> : <Tag>{t("Member")}</Tag> },
              { key: "c", label: t("Created"), children: new Date(user.createdAt).toLocaleDateString() },
            ]} />
          </Card>
          <Card title={t("Preferences")} style={{ marginTop: 16 }}>
            <Descriptions column={1} items={[
              { key: "lang", label: t("Language"), children: <Segmented value={prefs.lang} onChange={(v) => setPrefs({ lang: v as Lang })} options={[{ value: "zh", label: "中文" }, { value: "en", label: "English" }]} /> },
              { key: "theme", label: t("Theme"), children: <Segmented value={prefs.theme} onChange={(v) => setPrefs({ theme: v as Theme })} options={[{ value: "system", label: t("System") }, { value: "light", label: t("Light") }, { value: "dark", label: t("Dark") }]} /> },
              { key: "hop", label: t("Hopping chipmunk while loading"), children: <Switch checked={prefs.hop} onChange={(v) => setPrefs({ hop: v })} /> },
            ]} />
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card title={t("Change password")}>
            <Form form={form} layout="vertical" onFinish={change} requiredMark={false}>
              <Form.Item name="current" label={t("Current password")} rules={[{ required: true }]}><Input.Password autoComplete="current-password" /></Form.Item>
              <Form.Item name="next" label={t("New password")} extra={t("At least 8 characters")} rules={[{ required: true, min: 8 }]}><Input.Password autoComplete="new-password" /></Form.Item>
              <Form.Item name="again" label={t("New password again")} dependencies={["next"]}
                rules={[{ required: true }, ({ getFieldValue }) => ({ validator: (_, v) => (v === getFieldValue("next") ? Promise.resolve() : Promise.reject(new Error(t("The two passwords differ")))) })]}>
                <Input.Password autoComplete="new-password" />
              </Form.Item>
              <Button type="primary" htmlType="submit" loading={busy}>{t("Change password")}</Button>
            </Form>
          </Card>
        </Col>
      </Row>
    </>
  );
}
