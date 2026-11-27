import { resolve } from "node:path";

export interface Config {
  port: number;
  host: string;
  dataDir: string;
  /** URL people and the CLI use to reach this server; used in device-login links. */
  publicUrl: string | null;
  /** Built web app to serve at "/", if present. */
  webDist: string | null;
  version: string;
}

export const VERSION = "0.1.0";

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const port = Number(env.CHIPMUNK_PORT ?? 4517);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new Error(`CHIPMUNK_PORT is not a port: ${env.CHIPMUNK_PORT}`);
  return {
    port,
    host: env.CHIPMUNK_HOST ?? "0.0.0.0",
    dataDir: resolve(env.CHIPMUNK_DATA_DIR ?? "./data"),
    publicUrl: env.CHIPMUNK_PUBLIC_URL?.replace(/\/+$/, "") || null,
    webDist: env.CHIPMUNK_WEB_DIST ?? resolve(import.meta.dir, "../../web/dist"),
    version: VERSION,
  };
}
