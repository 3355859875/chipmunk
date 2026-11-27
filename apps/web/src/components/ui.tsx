import { type ReactNode, useEffect, useState } from "react";
import { t } from "../i18n";
import { errorText } from "../errors";
import { ChipmunkIcon } from "./Chipmunk";

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal${wide ? " wide" : ""}`} role="dialog" aria-label={title}>
        <h3>{title}</h3>
        {children}
      </div>
    </div>
  );
}

let pushToast: (s: string) => void = () => {};
export const toast = (s: string) => pushToast(s);

export function Toasts() {
  const [msg, setMsg] = useState<{ s: string; id: number } | null>(null);
  pushToast = (s) => setMsg({ s, id: Date.now() });
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), 2600);
    return () => clearTimeout(t);
  }, [msg]);
  return msg ? <div className="toast" key={msg.id}>{msg.s}</div> : null;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <ChipmunkIcon />
      <div className="title">{title}</div>
      {children && <div>{children}</div>}
    </div>
  );
}

export function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null;
  return <div className="error">{errorText(error)}</div>;
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="field">
      <label>{label}</label>
      {children}
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}

export async function copy(text: string) {
  await navigator.clipboard.writeText(text);
  toast(t("Copied"));
}

export function when(iso: string | null): string {
  if (!iso) return t("never");
  const d = new Date(iso), s = (Date.now() - d.getTime()) / 1000;
  if (s < 60) return t("just now");
  if (s < 3600) return t("{n} min ago", { n: Math.floor(s / 60) });
  if (s < 86400) return t("{n} h ago", { n: Math.floor(s / 3600) });
  return d.toLocaleDateString();
}
