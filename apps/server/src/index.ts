import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { createApp } from "./app";
import { loadConfig } from "./config";
import { openDb } from "./db";
import { purgeAudit } from "./lib/audit";
import { Logger } from "./lib/log";

const config = loadConfig();
const log = new Logger(config.logFormat);
mkdirSync(config.dataDir, { recursive: true });
const db = openDb(join(config.dataDir, "chipmunk.db"));
const { app, deps } = createApp({ db, config });

// Keep the audit log to its retention period: now, then daily.
const purge = () => {
  const n = purgeAudit(db, config.auditRetentionDays);
  if (n) log.info("audit purge", { removed: n, olderThanDays: config.auditRetentionDays });
};
purge();
setInterval(purge, 24 * 3600_000).unref();

const server = Bun.serve({ port: config.port, hostname: config.host, fetch: app.fetch, maxRequestBodySize: config.maxUploadBytes + 1024 * 1024 });

const shown = config.publicUrl ?? `http://${config.host === "0.0.0.0" ? "localhost" : config.host}:${server.port}`;
if (config.logFormat === "json") {
  log.info("listening", { url: shown, version: config.version });
  // The setup code has to reach whoever reads the logs (docker logs …).
  if (deps.setup.token) log.warn("first run: open /setup and enter the setup code", { url: `${shown}/setup`, setupCode: deps.setup.token });
} else {
  console.log(`🐿  chipmunk ${config.version} listening on ${shown}`);
  if (deps.setup.token) {
    console.log(`\n   First run: open ${shown}/setup and enter this setup code to create the admin:\n\n       ${deps.setup.token}\n`);
  }
}
