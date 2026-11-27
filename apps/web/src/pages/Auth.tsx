import { Button, Card, Form, Input, Typography } from "antd";
import { useState } from "react";
import { post } from "../api";
import { CHIPMUNK_URL } from "../components/Chipmunk";
import { ErrorAlert } from "../components/common";
import { t } from "../i18n";
import { navigate, useLocation } from "../router";
import { useSession } from "../session";

function Hero({ title, sub }: { title: string; sub: string }) {
  return (
    <div style={{ textAlign: "center", marginBottom: 24 }}>
      <img src={CHIPMUNK_URL} alt="" style={{ width: 72, height: 72 }} draggable={false} />
      <Typography.Title level={3} style={{ margin: "8px 0 4px" }}>{title}</Typography.Title>
      <Typography.Text type="secondary">{sub}</Typography.Text>
    </div>
  );
}

export function Setup() {
  const { refresh } = useSession();
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (v: { token: string; username: string; displayName?: string; password: string }) => {
    setBusy(true);
    setErr(null);
    try {
      await post("/setup", v);
      await refresh();
      navigate("/");
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <Hero title={t("Welcome to Chipmunk")} sub={t("Create the first admin account. The setup code is printed in the server log.")} />
      <ErrorAlert error={err} />
      <Form layout="vertical" onFinish={submit} requiredMark={false}>
        <Form.Item name="token" label={t("Setup code")} rules={[{ required: true }]}>
          <Input autoFocus placeholder="BCDFGHJK" style={{ fontFamily: "ui-monospace, monospace", letterSpacing: 2 }} />
        </Form.Item>
        <Form.Item name="username" label={t("Username")} extra={t("Letters, digits, . _ -")} rules={[{ required: true }]}>
          <Input autoComplete="username" />
        </Form.Item>
        <Form.Item name="displayName" label={t("Display name")}><Input /></Form.Item>
        <Form.Item name="password" label={t("Password")} extra={t("At least 8 characters")} rules={[{ required: true, min: 8 }]}>
          <Input.Password autoComplete="new-password" />
        </Form.Item>
        <Button type="primary" htmlType="submit" block size="large" loading={busy}>{t("Create admin")}</Button>
      </Form>
    </Card>
  );
}

export function Login() {
  const { refresh } = useSession();
  const { query } = useLocation();
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const next = query.get("next");
  const submit = async (v: { username: string; password: string }) => {
    setBusy(true);
    setErr(null);
    try {
      await post("/auth/login", v);
      await refresh();
      // Only same-site paths: never an open redirect.
      navigate(next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/", { replace: true });
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <Hero title={t("Sign in to Chipmunk")} sub={next?.startsWith("/cli/") ? t("Sign in, then approve the command-line login.") : t("Your company's knowledge, for you and your agents.")} />
      <ErrorAlert error={err} />
      <Form layout="vertical" onFinish={submit} requiredMark={false}>
        <Form.Item name="username" label={t("Username")} rules={[{ required: true }]}>
          <Input autoFocus autoComplete="username" size="large" />
        </Form.Item>
        <Form.Item name="password" label={t("Password")} rules={[{ required: true }]}>
          <Input.Password autoComplete="current-password" size="large" />
        </Form.Item>
        <Button type="primary" htmlType="submit" block size="large" loading={busy}>{t("Sign in")}</Button>
      </Form>
      <Typography.Paragraph type="secondary" style={{ marginTop: 16, marginBottom: 0, textAlign: "center", fontSize: 13 }}>
        {t("No account? Ask an administrator to create one.")}
      </Typography.Paragraph>
    </Card>
  );
}
