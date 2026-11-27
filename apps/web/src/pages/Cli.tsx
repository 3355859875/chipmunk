import { type FormEvent, useEffect, useState } from "react";
import { get, post } from "../api";
import { ChipmunkIcon } from "../components/Chipmunk";
import { ErrorBox } from "../components/ui";
import { t } from "../i18n";
import { useLocation } from "../router";
import { useUser } from "../session";

function Grant({ name, scope, kbs, ttlDays }: { name: string; scope: string; kbs: string[] | null; ttlDays: number | null }) {
  const user = useUser();
  return (
    <div className="grant">
      <div><span>{t("Device")}</span><b>{name}</b></div>
      <div><span>{t("Account")}</span><b>{user.displayName} (@{user.username})</b></div>
      <div><span>{t("Access")}</span><b>{scope === "write" ? t("Read and add documents") : t("Read only")}</b></div>
      <div><span>{t("Knowledge bases")}</span><b>{kbs?.length ? kbs.join(", ") : t("All you can read")}</b></div>
      <div><span>{t("Expires")}</span><b>{ttlDays ? t("In {n} days").replace("{n}", String(ttlDays)) : t("Never")}</b></div>
    </div>
  );
}

function Done({ ok, text }: { ok: boolean; text: string }) {
  return (
    <div className="center">
      <div className="card authcard" style={{ textAlign: "center" }}>
        <div className="logo"><ChipmunkIcon /></div>
        <h1>{ok ? t("Approved") : t("Denied")}</h1>
        <p className="lead">{text}</p>
      </div>
    </div>
  );
}

/** Opened by `chipmunk login`: approve, and the browser hands the code back to the CLI. */
export function CliAuthorize() {
  const { query } = useLocation();
  const kbs = query.get("kbs")?.split(",").filter(Boolean) ?? null;
  const ttl = Number(query.get("ttl")) || null;
  const p = {
    port: Number(query.get("port")), state: query.get("state") ?? "", challenge: query.get("challenge") ?? "",
    name: query.get("name") ?? "", scope: query.get("scope") ?? "read", kbs: kbs?.length ? kbs : null, ttlDays: ttl,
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
    <div className="center">
      <div className="card authcard">
        <div className="logo"><ChipmunkIcon /></div>
        <h1>{t("Allow command-line access?")}</h1>
        <p className="lead">{t("A chipmunk CLI on a computer is asking for an API key.")}</p>
        <ErrorBox error={err} />
        {valid ? (
          <>
            <Grant name={p.name} scope={p.scope} kbs={p.kbs} ttlDays={p.ttlDays} />
            <p className="muted small">{t("Only approve if you just ran chipmunk login yourself. You can revoke the key any time under API keys.")}</p>
            <div style={{ display: "flex", gap: 10, marginTop: 18 }}>
              <button className="btn big" style={{ flex: 1 }} onClick={() => setResult("denied")}>{t("Deny")}</button>
              <button className="btn primary big" style={{ flex: 1 }} onClick={approve}>{t("Approve")}</button>
            </div>
          </>
        ) : <div className="error">{t("This link is incomplete. Run chipmunk login again.")}</div>}
      </div>
    </div>
  );
}

/** For `chipmunk login --device`: type the code the terminal shows. */
export function CliDevice() {
  const { query } = useLocation();
  const [code, setCode] = useState(query.get("code") ?? "");
  const [found, setFound] = useState<{ userCode: string; keyName: string; scope: string; kbs: string[] | null; ttlDays: number | null } | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [result, setResult] = useState<"approved" | "denied" | null>(null);

  const look = async (e?: FormEvent) => {
    e?.preventDefault();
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
    <div className="center">
      <div className="card authcard">
        <div className="logo"><ChipmunkIcon /></div>
        <h1>{t("Connect a device")}</h1>
        <p className="lead">{t("Enter the code shown by chipmunk login --device.")}</p>
        <ErrorBox error={err} />
        {!found ? (
          <form onSubmit={look}>
            <input className="input code-input" autoFocus value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXX-XXXX" />
            <button className="btn primary big" style={{ marginTop: 14 }} disabled={code.replace(/[^a-z]/gi, "").length < 8}>{t("Continue")}</button>
          </form>
        ) : (
          <>
            <Grant name={found.keyName} scope={found.scope} kbs={found.kbs} ttlDays={found.ttlDays} />
            <div style={{ display: "flex", gap: 10 }}>
              <button className="btn big" style={{ flex: 1 }} onClick={() => decide(false)}>{t("Deny")}</button>
              <button className="btn primary big" style={{ flex: 1 }} onClick={() => decide(true)}>{t("Approve")}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
