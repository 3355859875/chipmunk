import { Alert, Button, Card, Descriptions, Flex, Input, Result, Tag, Typography } from "antd";
import { useEffect, useState } from "react";
import { get, post } from "../api";
import { CHIPMUNK_URL } from "../components/Chipmunk";
import { ErrorAlert } from "../components/common";
import { t } from "../i18n";
import { useLocation } from "../router";
import { useUser } from "../session";

interface GrantView { name: string; scope: string; kbs: string[] | null; ttlDays: number | null }

/** What the key will be allowed to do, shown before anyone approves it. */
function Grant({ name, scope, kbs, ttlDays }: GrantView) {
  const user = useUser();
  return (
    <Descriptions column={1} size="small" bordered style={{ margin: "16px 0" }}
      items={[
        { key: "device", label: t("Device"), children: name },
        { key: "account", label: t("Account"), children: `${user.displayName} (@${user.username})` },
        { key: "access", label: t("Access"), children: scope === "write" ? <Tag color="blue">{t("Read and add documents")}</Tag> : <Tag>{t("Read only")}</Tag> },
        { key: "kbs", label: t("Knowledge bases"), children: kbs?.length ? kbs.map((k) => <Tag key={k}>{k}</Tag>) : t("All you can read") },
        { key: "expires", label: t("Expires"), children: ttlDays ? t("In {n} days", { n: ttlDays }) : t("Never") },
      ]} />
  );
}

function Head({ title, sub }: { title: string; sub: string }) {
  return (
    <div style={{ textAlign: "center" }}>
      <img src={CHIPMUNK_URL} alt="" style={{ width: 64, height: 64 }} draggable={false} />
      <Typography.Title level={4} style={{ margin: "6px 0 4px" }}>{title}</Typography.Title>
      <Typography.Text type="secondary">{sub}</Typography.Text>
    </div>
  );
}

function Done({ ok, text }: { ok: boolean; text: string }) {
  return <Card><Result status={ok ? "success" : "warning"} title={ok ? t("Approved") : t("Denied")} subTitle={text} /></Card>;
}

/** Opened by `chipmunk login`: approve, and the browser hands the code back to the CLI. */
export function CliAuthorize() {
  const { query } = useLocation();
  const kbs = query.get("kbs")?.split(",").filter(Boolean) ?? null;
  const p = {
    port: Number(query.get("port")), state: query.get("state") ?? "", challenge: query.get("challenge") ?? "",
    name: query.get("name") ?? "", scope: query.get("scope") ?? "read", kbs: kbs?.length ? kbs : null, ttlDays: Number(query.get("ttl")) || null,
  };
  const [err, setErr] = useState<unknown>(null);
  const [result, setResult] = useState<"approved" | "denied" | null>(null);
  const valid = p.port > 0 && p.state && p.challenge && p.name;

  const approve = async () => {
    setErr(null);
    try {
      const { redirect } = await post<{ redirect: string }>("/cli/authorize", p);
      setResult("approved");
      location.href = redirect;
    } catch (e) {
      setErr(e);
    }
  };

  if (result === "approved") return <Done ok text={t("Go back to your terminal; you can close this tab.")} />;
  if (result === "denied") return <Done ok={false} text={t("The command line was not given access. You can close this tab.")} />;
  return (
    <Card>
      <Head title={t("Allow command-line access?")} sub={t("A chipmunk CLI on a computer is asking for an API key.")} />
      <div style={{ marginTop: 16 }}><ErrorAlert error={err} /></div>
      {valid ? (
        <>
          <Grant {...p} />
          <Alert type="info" showIcon title={t("Only approve if you just ran chipmunk login yourself. You can revoke the key any time under Agent access.")} />
          <Flex gap={10} style={{ marginTop: 18 }}>
            <Button block size="large" onClick={() => setResult("denied")}>{t("Deny")}</Button>
            <Button block size="large" type="primary" onClick={approve}>{t("Approve")}</Button>
          </Flex>
        </>
      ) : <Alert type="error" showIcon title={t("This link is incomplete. Run chipmunk login again.")} />}
    </Card>
  );
}

/** For `chipmunk login --device`: type the code the terminal shows. */
export function CliDevice() {
  const { query } = useLocation();
  const [code, setCode] = useState(query.get("code") ?? "");
  const [found, setFound] = useState<{ userCode: string; keyName: string; scope: string; kbs: string[] | null; ttlDays: number | null } | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [result, setResult] = useState<"approved" | "denied" | null>(null);

  const look = async () => {
    setErr(null);
    try {
      setFound(await get(`/cli/device/${encodeURIComponent(code.trim())}`));
    } catch (e) {
      setErr(e);
    }
  };
  useEffect(() => { if (query.get("code")) void look(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const decide = async (approve: boolean) => {
    try {
      await post(`/cli/device/${encodeURIComponent(found!.userCode)}`, { approve });
      setResult(approve ? "approved" : "denied");
    } catch (e) {
      setErr(e);
    }
  };

  if (result) return <Done ok={result === "approved"} text={result === "approved" ? t("The terminal will finish signing in within a few seconds.") : t("The command line was not given access. You can close this tab.")} />;
  return (
    <Card>
      <Head title={t("Connect a device")} sub={t("Enter the code shown by chipmunk login --device.")} />
      <div style={{ marginTop: 16 }}><ErrorAlert error={err} /></div>
      {!found ? (
        <Flex vertical gap={14} style={{ marginTop: 8 }}>
          <Input size="large" autoFocus value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXX-XXXX" onPressEnter={look}
            style={{ textAlign: "center", fontFamily: "ui-monospace, monospace", fontSize: 22, letterSpacing: 4 }} />
          <Button type="primary" size="large" block disabled={code.replace(/[^a-z]/gi, "").length < 8} onClick={look}>{t("Continue")}</Button>
        </Flex>
      ) : (
        <>
          <Grant name={found.keyName} scope={found.scope} kbs={found.kbs} ttlDays={found.ttlDays} />
          <Flex gap={10}>
            <Button block size="large" onClick={() => decide(false)}>{t("Deny")}</Button>
            <Button block size="large" type="primary" onClick={() => decide(true)}>{t("Approve")}</Button>
          </Flex>
        </>
      )}
    </Card>
  );
}
