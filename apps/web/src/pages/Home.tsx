import type { KnowledgeBase } from "@chipmunk/sdk";
import { type FormEvent, useState } from "react";
import { get, post } from "../api";
import { Hop } from "../components/Hop";
import { Icon } from "../components/icons";
import { Empty, ErrorBox, Field, Modal } from "../components/ui";
import { useLoad } from "../hooks";
import { t } from "../i18n";
import { Link, navigate } from "../router";
import { useUser } from "../session";

export function Home() {
  const user = useUser();
  const { data, error, ready } = useLoad(() => get<{ kbs: KnowledgeBase[] }>("/kbs").then((r) => r.kbs), []);
  const [creating, setCreating] = useState(false);
  return (
    <>
      <div className="row-between">
        <div>
          <h1>{t("Knowledge bases")}</h1>
          <p className="lead">{user.role === "admin" ? t("Everything in this burrow. Create a knowledge base, then choose who may read or edit it.") : t("The knowledge bases you have been given access to.")}</p>
        </div>
        {user.role === "admin" && <button className="btn primary" onClick={() => setCreating(true)}><Icon name="plus" />{t("New knowledge base")}</button>}
      </div>
      <ErrorBox error={error} />
      <Hop ready={ready}>
        {data && data.length === 0 && (
          <div className="card"><Empty title={t("No knowledge bases yet")}>{user.role === "admin" ? t("Create the first one to start storing notes.") : t("Ask an admin to add you to one.")}</Empty></div>
        )}
        <div className="grid">
          {data?.map((kb) => (
            <Link key={kb.id} to={`/kb/${kb.slug}`} className="card kbcard">
              <div className="name">{kb.name}</div>
              <div className="desc">{kb.description || <span className="muted">{t("No description")}</span>}</div>
              <div className="foot">
                <span className="mono">{kb.slug}</span><span>·</span><span>{t("{n} docs", { n: kb.docCount })}</span>
                <span className="spacer" />
                <span className={`badge${kb.access === "editor" ? " accent" : ""}`}>{kb.access === "editor" ? t("editor") : t("reader")}</span>
              </div>
            </Link>
          ))}
        </div>
      </Hop>
      {creating && <NewKb onClose={() => setCreating(false)} />}
    </>
  );
}

function NewKb({ onClose }: { onClose: () => void }) {
  const [f, setF] = useState({ name: "", slug: "", description: "" });
  const [touched, setTouched] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const autoSlug = (name: string) => name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const { kb } = await post<{ kb: KnowledgeBase }>("/kbs", f);
      navigate(`/kb/${kb.slug}`);
    } catch (e) {
      setErr(e);
    }
  };
  return (
    <Modal title={t("New knowledge base")} onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox error={err} />
        <Field label={t("Name")}>
          <input className="input" autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value, slug: touched ? f.slug : autoSlug(e.target.value) })} />
        </Field>
        <Field label={t("Slug")} hint={t("Lowercase letters, digits and -; used in the CLI, e.g. --kb research")}>
          <input className="input mono" value={f.slug} onChange={(e) => { setTouched(true); setF({ ...f, slug: e.target.value }); }} />
        </Field>
        <Field label={t("Description")}>
          <input className="input" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        </Field>
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>{t("Cancel")}</button>
          <button className="btn primary" disabled={!f.name || !f.slug}>{t("Create")}</button>
        </div>
      </form>
    </Modal>
  );
}
