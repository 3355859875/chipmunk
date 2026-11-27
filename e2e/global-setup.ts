import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Starts a fresh server for the run and hands the tests its setup code
 * (CHIPMUNK_E2E_SETUP_CODE), read from the server's own log like an admin would.
 */
export default async function globalSetup() {
  const root = join(import.meta.dirname, "..");
  if (!existsSync(join(root, "apps/web/dist/index.html"))) throw new Error("Build the web app first: bun run build");
  const data = mkdtempSync(join(tmpdir(), "chipmunk-e2e-"));
  const bun = process.env.BUN_BIN ?? "bun";
  const server: ChildProcess = spawn(bun, ["apps/server/src/index.ts"], {
    cwd: root,
    env: { ...process.env, CHIPMUNK_DATA_DIR: data, CHIPMUNK_PORT: "4599", CHIPMUNK_HOST: "127.0.0.1", CHIPMUNK_LOG_FORMAT: "json" },
    stdio: ["ignore", "pipe", "pipe"],
  });

  const code = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("The server did not print a setup code within 15 s")), 15_000);
    let buf = "";
    const read = (chunk: Buffer) => {
      buf += chunk.toString();
      const m = buf.match(/"setupCode":"([A-Z]+)"/);
      if (m) { clearTimeout(timer); resolve(m[1]!); }
    };
    server.stdout!.on("data", read);
    server.stderr!.on("data", read);
    server.on("exit", (c) => reject(new Error(`The server exited (${c}):\n${buf}`)));
  });
  process.env.CHIPMUNK_E2E_SETUP_CODE = code;

  return async () => {
    server.kill();
    rmSync(data, { recursive: true, force: true });
  };
}
