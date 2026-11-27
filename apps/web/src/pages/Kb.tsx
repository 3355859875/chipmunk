import type { DocumentSummary, KbMember, KnowledgeBase, User } from "@chipmunk/sdk";
import { type FormEvent, useRef, useState } from "react";
import { api, get, post } from "../api";
import { Hop } from "../components/Hop";
import { Icon } from "../components/icons";
import { Empty, ErrorBox, Field, Modal, toast, when } from "../components/ui";
import { useLoad } from "../hooks";
import { t } from "../i18n";
import { Link, navigate } from "../router";
import { useUser } from "../session";

export function Kb({ slug }: { slug: string }) {
  const user = useUser();
  const kb = useLoad(() => get<{ kb: KnowledgeBase }>(`/kbs/${encodeURIComponent(slug)}`).then((r) => r.kb), [slug]);
  const docs = useLoad(() => get<{ docs: DocumentSummary[] }>(`/kbs/${encodeURIComponent(slug)}/docs`).then((r) => r.docs), [slug]);
  const [tab, setTab] = useState<"docs" | "members">("docs");
  const [writing, setWriting] = useState(false);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const k = kb.data;
  const canEdit = !!k && k.access !== "reader";

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    let ok = 0;
    for (const f of files) {
      const form = new FormData();
      form.set("file", f);
      try {
        await api("POST", `/kbs/${encodeURIComponent(slug)}/docs`, form);
        ok++;
      } catch (e) {
        toast(`${f.name}: ${(e as Error).message}`);
      }
    }
    setBusy(false);
    if (file.current) file.current.value = "";
    if (ok) toast(t("Added {n} documents", { n: ok }));
    docs.reload();
  };

  return (
    <>
      <Link to="/" className="btn ghost" style={{ marginLeft: -10 }}><Icon name="back" />{t("Knowledge bases")}</Link>
      <ErrorBox error={kb.error} />
      {k && (
        <div className="row-between" style={{ marginTop: 4 }}>
          <div style={{ minWidth: 0 }}>
            <h1>{k.name}</h1>
            <p className="lead"><span className="mono">{k.slug}</span>{k.description && <> · {k.description}</>}</p>
          </div>
          {user.role === "admin" && (
            <div className="seg">
              <button className={tab === "docs" ? "on" : ""} onClick={() => setTab("docs")}>{t("Documents")}</button>
              <button className={tab === "members" ? "on" : ""} onClick={() => setTab("members")}>{t("Members")}</button>
            </div>
          )}
        </div>
      )}

      {tab === "members" && k ? <Members kb={k} /> : (
        <>
          {canEdit && (
            <div style={{ display: "flex", gap: 8, margin: "4px 0 14px" }}>
              <button className="btn primary" onClick={() => setWriting(true)}><Icon name="edit" />{t("New note")}</button>
              <button className="btn" disabled={busy} onClick={() => file.current?.click()}><Icon name="upload" />{busy ? t("Uploading…") : t("Upload files")}</button>
              <input ref={file} type="file" multiple accept=".md,.markdown,.txt,text/markdown,text/plain" hidden onChange={(e) => upload(e.target.files)} />
              <span className="spacer" />
              <span className="muted small" style={{ alignSelf: "center" }}>{t("Markdown and text for now; PDF, images and video are coming.")}</span>
            </div>
          )}
          <ErrorBox error={docs.error} />
          <Hop ready={docs.ready}>
            {docs.data?.length === 0 ? (
              <div className="card"><Empty title={t("No documents yet")}>{canEdit ? t("Write a note or upload Markdown files. Link notes with [[Title]].") : t("Nothing has been added here yet.")}</Empty></div>
            ) : (
              <div className="card list">
                {docs.data?.map((d) => (
                  <Link key={d.id} to={`/doc/${d.id}`} className="item">
                    <Icon name="file" className="muted" />
                    <div className="main">
                      <div className="title">{d.title}</div>
                      <div className="sub">{d.filename ?? t("note")}<span className="sep">·</span>{t("updated {when}", { when: when(d.updatedAt) })}{d.createdBy && <><span className="sep">·</span>@{d.createdBy}</>}</div>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </Hop>
        </>
      )}
      {writing && <NoteEditor slug={slug} onClose={() => setWriting(false)} />}
    </>
  );
}

export function NoteEditor({ slug, doc, onClose, onSaved }: { slug?: string; doc?: { id: string; title: string; content: string }; onClose: () => void; onSaved?: () => void }) {
  const [f, setF] = useState({ title: doc?.title ?? "", content: doc?.content ?? "" });
  const [err, setErr] = useState<unknown>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      if (doc) {
        await api("PUT", `/docs/${doc.id}`, f);
        onSaved?.();
        onClose();
      } else {
        const r = await post<{ doc: DocumentSummary }>(`/kbs/${encodeURIComponent(slug!)}/docs`, f);
        navigate(`/doc/${r.doc.id}`);
      }
    } catch (e) {
      setErr(e);
    }
  };
  return (
    <Modal title={doc ? t("Edit note") : t("New note")} onClose={onClose} wide>
      <form onSubmit={submit}>
        <ErrorBox error={err} />
        <Field label={t("Title")} hint={doc ? undefined : t("Leave empty to use the first # heading")}>
          <input className="input" autoFocus value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
        </Field>
        <Field label={t("Content (Markdown)")} hint={t("Link to other notes with [[Their title]].")}>
          <textarea className="textarea" value={f.content} onChange={(e) => setF({ ...f, content: e.target.value })} />
        </Field>
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>{t("Cancel")}</button>
          <button className="btn primary" disabled={!f.content.trim()}>{t("Save")}</button>
        </div>
      </form>
    </Modal>
  );
}

function Members({ kb }: { kb: KnowledgeBase }) {
  const members = useLoad(() => get<{ members: KbMember[] }>(`/kbs/${kb.id}/members`).then((r) => r.members), [kb.id]);
  const users = useLoad(() => get<{ users: User[] }>("/users").then((r) => r.users), []);
  const [pick, setPick] = useState({ userId: "", role: "reader" });
  const set = async (userId: string, role: string | null) => {
    try {
      await api("PUT", `/kbs/${kb.id}/members`, { userId, role });
      members.reload();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const inKb = new Set(members.data?.map((m) => m.userId));
  const candidates = users.data?.filter((u) => u.role !== "admin" && !u.disabled && !inKb.has(u.id)) ?? [];
  return (
    <>
      <p className="lead">{t("Admins can read and edit every knowledge base. Add members to let them read (reader) or also add and change documents (editor).")}</p>
      <Hop ready={members.ready && users.ready}>
        <div className="card list">
          {members.data?.length === 0 && <div className="item"><span className="muted">{t("No members yet.")}</span></div>}
          {members.data?.map((m) => (
            <div key={m.userId} className="item">
              <Icon name="user" className="muted" />
              <div className="main"><div className="title">@{m.username}</div></div>
              <div className="seg">
                <button className={m.role === "reader" ? "on" : ""} onClick={() => set(m.userId, "reader")}>{t("reader")}</button>
                <button className={m.role === "editor" ? "on" : ""} onClick={() => set(m.userId, "editor")}>{t("editor")}</button>
              </div>
              <button className="btn ghost danger" onClick={() => set(m.userId, null)}>{t("Remove")}</button>
            </div>
          ))}
        </div>
        {candidates.length > 0 && (
          <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
            <select className="select" value={pick.userId} onChange={(e) => setPick({ ...pick, userId: e.target.value })}>
              <option value="">{t("Choose a user…")}</option>
              {candidates.map((u) => <option key={u.id} value={u.id}>{u.displayName} (@{u.username})</option>)}
            </select>
            <select className="select" style={{ width: 140 }} value={pick.role} onChange={(e) => setPick({ ...pick, role: e.target.value })}>
              <option value="reader">{t("reader")}</option>
              <option value="editor">{t("editor")}</option>
            </select>
            <button className="btn primary" disabled={!pick.userId} onClick={() => { void set(pick.userId, pick.role); setPick({ ...pick, userId: "" }); }}>{t("Add")}</button>
          </div>
        )}
      </Hop>
    </>
  );
}
