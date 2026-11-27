import { type FormEvent, useState } from "react";
import { post } from "../api";
import { ErrorBox, Field, toast } from "../components/ui";
import { t } from "../i18n";
import { setPrefs, usePrefs } from "../prefs";

export function Settings() {
  const p = usePrefs();
  const [pw, setPw] = useState({ current: "", next: "" });
  const [err, setErr] = useState<unknown>(null);
  const change = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    try {
      await post("/me/password", pw);
      setPw({ current: "", next: "" });
      toast(t("Password changed; other sessions were signed out."));
    } catch (e) {
      setErr(e);
    }
  };
  const seg = <T extends string>(value: T, options: [T, string][], set: (v: T) => void) => (
    <div className="seg">{options.map(([v, l]) => <button key={v} type="button" className={value === v ? "on" : ""} onClick={() => set(v)}>{l}</button>)}</div>
  );
  return (
    <>
      <h1>{t("Settings")}</h1>
      <p className="lead">{t("Look and language are kept in this browser.")}</p>
      <div className="card list">
        <div className="item"><div className="main"><div className="title">{t("Theme")}</div></div>
          {seg(p.theme, [["system", t("System")], ["light", t("Light")], ["dark", t("Dark")]], (theme) => setPrefs({ theme }))}</div>
        <div className="item"><div className="main"><div className="title">{t("Language")}</div></div>
          {seg(p.lang, [["zh", "中文"], ["en", "English"]], (lang) => setPrefs({ lang }))}</div>
        <div className="item"><div className="main"><div className="title">{t("Loading chipmunk")}</div><div className="sub">{t("A chipmunk hops on whatever takes a moment to load. Turn it off for a quieter screen.")}</div></div>
          {seg(p.hop ? "on" : "off", [["on", t("On")], ["off", t("Off")]], (v) => setPrefs({ hop: v === "on" }))}</div>
      </div>
      <h2>{t("Password")}</h2>
      <form className="card pad" onSubmit={change} style={{ maxWidth: 440 }}>
        <ErrorBox error={err} />
        <Field label={t("Current password")}><input className="input" type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} autoComplete="current-password" /></Field>
        <Field label={t("New password")} hint={t("At least 8 characters")}><input className="input" type="password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} autoComplete="new-password" /></Field>
        <button className="btn primary" disabled={!pw.current || pw.next.length < 8}>{t("Change password")}</button>
      </form>
    </>
  );
}
