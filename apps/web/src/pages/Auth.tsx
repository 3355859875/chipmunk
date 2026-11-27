import { type FormEvent, useState } from "react";
import { post } from "../api";
import { ChipmunkIcon } from "../components/Chipmunk";
import { ErrorBox, Field } from "../components/ui";
import { t } from "../i18n";
import { navigate, useLocation } from "../router";
import { useSession } from "../session";

export function Setup() {
  const { refresh } = useSession();
  const [f, setF] = useState({ token: "", username: "", displayName: "", password: "" });
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await post("/setup", f);
      await refresh();
      navigate("/");
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="center">
      <form className="card authcard" onSubmit={submit}>
        <div className="logo"><ChipmunkIcon /></div>
        <h1>{t("Welcome to Chipmunk")}</h1>
        <p className="lead">{t("Create the first admin account. The setup code is printed in the server log.")}</p>
        <ErrorBox error={err} />
        <Field label={t("Setup code")}>
          <input className="input mono" autoFocus value={f.token} onChange={(e) => setF({ ...f, token: e.target.value })} placeholder="BCDFGHJK" />
        </Field>
        <Field label={t("Username")} hint={t("Letters, digits, . _ -")}>
          <input className="input" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} autoComplete="username" />
        </Field>
        <Field label={t("Display name")}>
          <input className="input" value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} />
        </Field>
        <Field label={t("Password")} hint={t("At least 8 characters")}>
          <input className="input" type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="new-password" />
        </Field>
        <button className="btn primary big" disabled={busy}>{t("Create admin")}</button>
      </form>
    </div>
  );
}

export function Login() {
  const { refresh } = useSession();
  const { query } = useLocation();
  const [f, setF] = useState({ username: "", password: "" });
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const next = query.get("next");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await post("/auth/login", f);
      await refresh();
      // Only same-site paths; never an absolute URL from the query string.
      navigate(next && next.startsWith("/") && !next.startsWith("//") ? next : "/", { replace: true });
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };
  const cli = next?.startsWith("/cli/");
  return (
    <div className="center">
      <form className="card authcard" onSubmit={submit}>
        <div className="logo"><ChipmunkIcon /></div>
        <h1>{t("Sign in")}</h1>
        <p className="lead">{cli ? t("Sign in to approve the command-line login.") : t("Your team's knowledge, in one burrow.")}</p>
        <ErrorBox error={err} />
        <Field label={t("Username")}>
          <input className="input" autoFocus value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} autoComplete="username" />
        </Field>
        <Field label={t("Password")}>
          <input className="input" type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="current-password" />
        </Field>
        <button className="btn primary big" disabled={busy}>{t("Sign in")}</button>
      </form>
    </div>
  );
}
