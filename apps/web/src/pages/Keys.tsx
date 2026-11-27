import type { ApiKeyInfo, IssuedKey } from "@chipmunk/sdk";
import { type FormEvent, useState } from "react";
import { api, get, post } from "../api";
import { Hop } from "../components/Hop";
import { Icon } from "../components/icons";
import { Empty, ErrorBox, Field, Modal, copy, toast, when } from "../components/ui";
import { useLoad } from "../hooks";
import { t } from "../i18n";

export function Keys() {
  const keys = useLoad(() => get<{ keys: ApiKeyInfo[] }>("/keys").then((r) => r.keys), []);
  const [creating, setCreating] = useState(false);
  const [issued, setIssued] = useState<IssuedKey | null>(null);
  const live = keys.data?.filter((k) => !k.revokedAt) ?? [];
  const dead = keys.data?.filter((k) => k.revokedAt) ?? [];
  const login = `chipmunk login --server ${location.origin}`;

  const revoke = async (k: ApiKeyInfo) => {
    if (!confirm(t("Revoke “{name}”? Anything using it stops working.", { name: k.name }))) return;
    try {
      await api("DELETE", `/keys/${k.id}`);
      keys.reload();
    } catch (e) {
      toast((e as Error).message);
    }
  };

  return (
    <>
      <div className="row-between">
        <div>
          <h1>{t("API keys")}</h1>
          <p className="lead">{t("Keys let the chipmunk CLI and your agents act as you. The usual way to get one is to run:")}</p>
        </div>
        <button className="btn" onClick={() => setCreating(true)}><Icon name="plus" />{t("Create key by hand")}</button>
      </div>
      <div className="card pad" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="row-between">
          <pre className="cmd" style={{ flex: 1 }}>{login}</pre>
          <button className="btn icon" title={t("Copy")} onClick={() => copy(login)}><Icon name="copy" /></button>
        </div>
        <div className="muted small">{t("It opens this site in your browser to approve, then saves the key on that computer. On a machine without a browser add --device. Then run chipmunk skill install so your agents know how to use it.")}</div>
      </div>

      <h2>{t("Active")}</h2>
      <ErrorBox error={keys.error} />
      <Hop ready={keys.ready}>
        {live.length === 0 ? <div className="card"><Empty title={t("No keys yet")} /></div> : (
          <div className="card list">
            {live.map((k) => (
              <div key={k.id} className="item">
                <Icon name="key" className="muted" />
                <div className="main">
                  <div className="title">{k.name}</div>
                  <div className="sub"><span className="mono">{k.preview}…</span><span className="sep">·</span>{t("created {when}", { when: when(k.createdAt) })}<span className="sep">·</span>{t("last used {when}", { when: when(k.lastUsedAt) })}</div>
                </div>
                <span className={`badge${k.scope === "write" ? " accent" : ""}`}>{k.scope === "write" ? t("read + write") : t("read only")}</span>
                <button className="btn ghost danger" onClick={() => revoke(k)}>{t("Revoke")}</button>
              </div>
            ))}
          </div>
        )}
        {dead.length > 0 && (
          <>
            <h2>{t("Revoked")}</h2>
            <div className="card list">
              {dead.slice(0, 10).map((k) => (
                <div key={k.id} className="item" style={{ opacity: 0.6 }}>
                  <Icon name="key" className="muted" />
                  <div className="main"><div className="title">{k.name}</div><div className="sub"><span className="mono">{k.preview}…</span><span className="sep">·</span>{t("revoked {when}", { when: when(k.revokedAt) })}</div></div>
                </div>
              ))}
            </div>
          </>
        )}
      </Hop>
      {creating && <NewKey onClose={() => setCreating(false)} onIssued={(k) => { setCreating(false); setIssued(k); keys.reload(); }} />}
      {issued && (
        <Modal title={t("Your new key")} onClose={() => setIssued(null)}>
          <p className="note">{t("Copy it now: it will not be shown again.")}</p>
          <div className="keybox" style={{ marginTop: 12 }}><span style={{ flex: 1 }}>{issued.key}</span><button className="btn icon" onClick={() => copy(issued.key)}><Icon name="copy" /></button></div>
          <p className="muted small" style={{ marginTop: 12 }}>{t("Use it as CHIPMUNK_API_KEY with CHIPMUNK_SERVER={origin}, or send Authorization: Bearer <key>.", { origin: location.origin })}</p>
          <div className="actions"><button className="btn primary" onClick={() => setIssued(null)}>{t("Done")}</button></div>
        </Modal>
      )}
    </>
  );
}

function NewKey({ onClose, onIssued }: { onClose: () => void; onIssued: (k: IssuedKey) => void }) {
  const [f, setF] = useState({ name: "", scope: "read" });
  const [err, setErr] = useState<unknown>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      onIssued(await post<IssuedKey>("/keys", f));
    } catch (e) {
      setErr(e);
    }
  };
  return (
    <Modal title={t("Create key by hand")} onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox error={err} />
        <Field label={t("Name")} hint={t("Where it will be used, e.g. “build server”")}>
          <input className="input" autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label={t("Access")}>
          <div className="seg">
            <button type="button" className={f.scope === "read" ? "on" : ""} onClick={() => setF({ ...f, scope: "read" })}>{t("read only")}</button>
            <button type="button" className={f.scope === "write" ? "on" : ""} onClick={() => setF({ ...f, scope: "write" })}>{t("read + write")}</button>
          </div>
        </Field>
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>{t("Cancel")}</button>
          <button className="btn primary" disabled={!f.name.trim()}>{t("Create")}</button>
        </div>
      </form>
    </Modal>
  );
}
