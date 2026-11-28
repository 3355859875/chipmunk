import { resolve } from "node:path";
import type { LogFormat } from "./lib/log";

export interface Config {
  port: number;
  host: string;
  dataDir: string;
  /** URL people and the CLI use to reach this server; used in device-login links. */
  publicUrl: string | null;
  /** Built web app to serve at "/", if present. */
  webDist: string | null;
  version: string;
  /** Days to keep audit entries; 0 keeps them forever. */
  auditRetentionDays: number;
  /** json (default off a terminal), text (default on one), or off */
  logFormat: LogFormat;
  /** Largest file one upload may carry, in bytes. */
  maxUploadBytes: number;
  /** Let web-page import reach private and loopback addresses (an intranet wiki, say). Off by default. */
  importPrivateUrls: boolean;
  /** Optional private WeMM service; disabled when absent. */
  wemmUrl: string | null;
  wemmTimeoutMs: number;
}

export const VERSION = "0.1.0";

function nonNegativeInt(env: Record<string, string | undefined>, name: string, fallback: number): number {
  const raw = env[name];
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) throw new Error(`${name} must be a whole number, 0 or more: ${raw}`);
  return n;
}

function bool(env: Record<string, string | undefined>, name: string): boolean {
  const raw = (env[name] ?? "").toLowerCase();
  if (raw === "" || raw === "0" || raw === "false" || raw === "no") return false;
  if (raw === "1" || raw === "true" || raw === "yes") return true;
  throw new Error(`${name} must be true or false: ${env[name]}`);
}

function logFormat(raw: string | undefined): LogFormat {
  if (!raw) return process.stdout.isTTY ? "text" : "json";
  if (raw === "json" || raw === "text" || raw === "off") return raw;
  throw new Error(`CHIPMUNK_LOG_FORMAT must be json, text or off: ${raw}`);
}

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const port = Number(env.CHIPMUNK_PORT ?? 4517);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new Error(`CHIPMUNK_PORT is not a port: ${env.CHIPMUNK_PORT}`);
  const wemmUrl = env.CHIPMUNK_WEMM_URL?.trim() || null;
  if (wemmUrl) {
    let url: URL;
    try { url = new URL(wemmUrl); } catch { throw new Error("CHIPMUNK_WEMM_URL must be a valid http(s) URL"); }
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error("CHIPMUNK_WEMM_URL must be a valid http(s) URL without credentials or query");
  }
  const wemmTimeoutMs = nonNegativeInt(env, "CHIPMUNK_WEMM_TIMEOUT_MS", 120_000);
  if (!wemmTimeoutMs) throw new Error("CHIPMUNK_WEMM_TIMEOUT_MS must be greater than zero");
  return {
    port,
    host: env.CHIPMUNK_HOST ?? "0.0.0.0",
    dataDir: resolve(env.CHIPMUNK_DATA_DIR ?? "./data"),
    publicUrl: env.CHIPMUNK_PUBLIC_URL?.replace(/\/+$/, "") || null,
    webDist: env.CHIPMUNK_WEB_DIST ?? resolve(import.meta.dir, "../../web/dist"),
    version: VERSION,
    auditRetentionDays: nonNegativeInt(env, "CHIPMUNK_AUDIT_RETENTION_DAYS", 365),
    logFormat: logFormat(env.CHIPMUNK_LOG_FORMAT),
    maxUploadBytes: Math.max(1, nonNegativeInt(env, "CHIPMUNK_MAX_UPLOAD_MB", 50)) * 1024 * 1024,
    importPrivateUrls: bool(env, "CHIPMUNK_IMPORT_PRIVATE_URLS"),
    wemmUrl,
    wemmTimeoutMs,
  };
}
