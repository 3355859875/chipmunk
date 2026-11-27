import { useSyncExternalStore } from "react";

// Per-browser preferences, kept in localStorage.

export type Theme = "system" | "light" | "dark";
export type Lang = "zh" | "en";
export interface Prefs {
  theme: Theme;
  lang: Lang;
  /** The chipmunk that hops on slow loads (off for quiet screens or slow machines). */
  hop: boolean;
}

const KEY = "chipmunk.prefs";
const defaults = (): Prefs => ({
  theme: "system",
  lang: navigator.language.toLowerCase().startsWith("zh") ? "zh" : "en",
  hop: true,
});

let current: Prefs = { ...defaults(), ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Prefs>) };
const listeners = new Set<() => void>();

export function getPrefs() {
  return current;
}

export function setPrefs(patch: Partial<Prefs>) {
  current = { ...current, ...patch };
  localStorage.setItem(KEY, JSON.stringify(current));
  applyTheme();
  listeners.forEach((l) => l());
}

export function usePrefs(): Prefs {
  return useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => current);
}

export function applyTheme() {
  const t = current.theme;
  if (t === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
  document.documentElement.lang = current.lang === "zh" ? "zh-CN" : "en";
}
