import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { KeyScope } from "@chipmunk/sdk";

export interface Saved {
  server: string;
  apiKey: string;
  username: string;
  keyName: string;
  scope: KeyScope;
  savedAt: string;
}

export function configPath(env = process.env): string {
  if (env.CHIPMUNK_CONFIG) return env.CHIPMUNK_CONFIG;
  const base = env.XDG_CONFIG_HOME || join(homedir(), ".config");
  return join(base, "chipmunk", "config.json");
}

export function load(env = process.env): Saved | null {
  const p = configPath(env);
  if (!existsSync(p)) return null;
  try {
    return JSON.parse(readFileSync(p, "utf8")) as Saved;
  } catch {
    return null;
  }
}

/** Writes the credentials readable by this user only. */
export function save(s: Saved, env = process.env) {
  const p = configPath(env);
  mkdirSync(dirname(p), { recursive: true, mode: 0o700 });
  writeFileSync(p, JSON.stringify(s, null, 2) + "\n", { mode: 0o600 });
  chmodSync(p, 0o600);
}

export function clear(env = process.env) {
  rmSync(configPath(env), { force: true });
}

/** Where to talk to and with which key: env vars win over the saved login. */
export function resolveAuth(env = process.env): { server: string | null; apiKey: string | null } {
  const saved = load(env);
  return {
    server: env.CHIPMUNK_SERVER ? normalizeServer(env.CHIPMUNK_SERVER) : (saved?.server ?? null),
    apiKey: env.CHIPMUNK_API_KEY ?? saved?.apiKey ?? null,
  };
}

export function normalizeServer(s: string): string {
  let url = s.trim();
  if (!/^https?:\/\//i.test(url)) url = "http://" + url;
  const u = new URL(url);
  return u.origin + u.pathname.replace(/\/+$/, "");
}
