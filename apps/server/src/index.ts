import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { createApp } from "./app";
import { loadConfig } from "./config";
import { openDb } from "./db";

const config = loadConfig();
mkdirSync(config.dataDir, { recursive: true });
const db = openDb(join(config.dataDir, "chipmunk.db"));
const { app, deps } = createApp({ db, config });

const server = Bun.serve({ port: config.port, hostname: config.host, fetch: app.fetch, maxRequestBodySize: 8 * 1024 * 1024 });

const shown = config.publicUrl ?? `http://${config.host === "0.0.0.0" ? "localhost" : config.host}:${server.port}`;
console.log(`🐿  chipmunk ${config.version} listening on ${shown}`);
if (deps.setup.token) {
  console.log(`\n   First run: open ${shown}/setup and enter this setup code to create the admin:\n\n       ${deps.setup.token}\n`);
}
