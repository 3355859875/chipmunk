// Writes the OpenAPI document to docs/openapi.json, so it can be read on GitHub
// and diffed in review:  bun run openapi
// A test fails when the file is out of date.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createApp } from "./app";
import { loadConfig } from "./config";
import { openDb } from "./db";

export const OPENAPI_FILE = join(import.meta.dir, "../../../docs/openapi.json");

export async function openApiText(): Promise<string> {
  const config = { ...loadConfig({}), webDist: null, logFormat: "off" as const };
  const { app } = createApp({ db: openDb(":memory:"), config, setupToken: "EXPORT" });
  const doc = await (await app.request("http://localhost/api/openapi.json")).json();
  return JSON.stringify(doc, null, 2) + "\n";
}

if (import.meta.main) {
  writeFileSync(OPENAPI_FILE, await openApiText());
  console.log(`Wrote ${OPENAPI_FILE}`);
}
