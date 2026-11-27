import type { User } from "@chipmunk/sdk";
import { type FormEvent, useState } from "react";
import { api, get, post } from "../api";
import { Hop } from "../components/Hop";
import { Icon } from "../components/icons";
import { ErrorBox, Field, Modal, toast, when } from "../components/ui";
import { useLoad } from "../hooks";
import { t } from "../i18n";
import { useUser } from "../session";

export function Admin() {
  const me = useUser();
  const users = useLoad(() => get<{ users: User[] }>("/users").then((r) => r.users), []);
  const [creating, setCreating] = useState(false);
  const [resetting, setResetting] = useState<User | null>(null);

  const patch = async (u: User, body: Record<string, unknown>) => {
    try {
      await api("PATCH", `/users/${u.id}`, body);
      users.reload();
    } catch (e) {
      toast((e as Error).message);
    }
  };

  return (
    <>
      <div className="row-between">
        <div>
          <h1>{t("Users")}</h1>
          <p className="lead">{t("Accounts are created by admins. Give members access per knowledge base, on its Members tab.")}</p>
        </div>
        <button className="btn primary" onClick={() => setCreating(true)}><Icon name="plus" />{t("New user")}</button>
      </div>
      <ErrorBox error={users.error} />
      <Hop ready={users.ready}>
        <div className="card list">
          {users.data?.map((u) => (
            <div key={u.id} className="item" style={{ opacity: u.disabled ? 0.55 : 1 }}>
              <Icon name="user" className="muted" />
              <div className="main">
                <div className="title">{u.displayName} <span className="muted" style={{ fontWeight: 400 }}>@{u.username}</span></div>
                <div className="sub"><span className={`dot${u.disabled ? " off" : ""}`} />{u.disabled ? t("disabled") : t("active")}<span className="sep">·</span>{t("joined {when}", { when: when(u.createdAt) })}</div>
              </div>
              <div className="seg">
                <button className={u.role === "member" ? "on" : ""} onClick={() => patch(u, { role: "member" })}>{t("member")}</button>
                <button className={u.role === "admin" ? "on" : ""} onClick={() => patch(u, { role: "admin" })}>{t("admin")}</button>
              </div>
              <button className="btn ghost" onClick={() => setResetting(u)}>{t("Reset password")}</button>
              {u.id !== me.id && (
                <button className={`btn ghost${u.disabled ? "" : " danger"}`} onClick={() => patch(u, { disabled: !u.disabled })}>{u.disabled ? t("Enable") : t("Disable")}</button>
              )}
            </div>
          ))}
        </div>
      </Hop>
      {creating && <NewUser onClose={() => setCreating(false)} onDone={() => { setCreating(false); users.reload(); }} />}
      {resetting && <ResetPassword user={resetting} onClose={() => setResetting(null)} />}
    </>
  );
}

function NewUser({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ username: "", displayName: "", password: "", role: "member" });
  const [err, setErr] = useState<unknown>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await post("/users", f);
      toast(t("Created @{name}", { name: f.username }));
      onDone();
    } catch (e) {
      setErr(e);
    }
  };
  return (
    <Modal title={t("New user")} onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox error={err} />
        <Field label={t("Username")} hint={t("Letters, digits, . _ -")}><input className="input" autoFocus value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} /></Field>
        <Field label={t("Display name")}><input className="input" value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} /></Field>
        <Field label={t("Initial password")} hint={t("At least 8 characters; tell them to change it in Settings.")}><input className="input" type="text" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
        <Field label={t("Role")}>
          <div className="seg">
            <button type="button" className={f.role === "member" ? "on" : ""} onClick={() => setF({ ...f, role: "member" })}>{t("member")}</button>
            <button type="button" className={f.role === "admin" ? "on" : ""} onClick={() => setF({ ...f, role: "admin" })}>{t("admin")}</button>
          </div>
        </Field>
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>{t("Cancel")}</button>
          <button className="btn primary" disabled={!f.username || f.password.length < 8}>{t("Create")}</button>
        </div>
      </form>
    </Modal>
  );
}

function ResetPassword({ user, onClose }: { user: User; onClose: () => void }) {
  const [pw, setPw] = useState("");
  const [err, setErr] = useState<unknown>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api("PATCH", `/users/${user.id}`, { password: pw });
      toast(t("Password changed; @{name} is signed out everywhere.", { name: user.username }));
      onClose();
    } catch (e) {
      setErr(e);
    }
  };
  return (
    <Modal title={t("Reset password for @{name}", { name: user.username })} onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox error={err} />
        <Field label={t("New password")} hint={t("At least 8 characters")}><input className="input" type="text" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>{t("Cancel")}</button>
          <button className="btn primary" disabled={pw.length < 8}>{t("Save")}</button>
        </div>
      </form>
    </Modal>
  );
}
