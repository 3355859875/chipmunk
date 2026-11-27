import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** A small intranet-like site for the web-page import test (CHIPMUNK_E2E_SITE). */
async function startSite(root: string) {
  const png = readFileSync(join(root, "apps/server/test/fixtures/chart.png"));
  const para = "<p>交接班时，交班人须当面说明设备运行状态、未处理的告警和当班的操作记录，接班人逐项核对后在交接簿上签字。</p>";
  const page = `<!doctype html><html><head><meta charset="utf-8"><title>值班交接规范 - 运维内网</title></head><body>
    <nav>首页 · 制度 · 联系我们</nav>
    <article><h1>值班交接规范</h1>${para.repeat(4)}<img src="/img/handover.png" alt="交接簿样例">
    <p>如遇设备故障，按 <a href="/faults">故障处理流程</a> 上报。</p></article>
    <footer>运维部 版权所有</footer></body></html>`;
  const site = createServer((req, res) => {
    if (req.url === "/handbook") res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(page);
    else if (req.url === "/img/handover.png") res.writeHead(200, { "content-type": "image/png" }).end(png);
    else res.writeHead(404).end();
  });
  await new Promise<void>((r) => site.listen(0, "127.0.0.1", r));
  process.env.CHIPMUNK_E2E_SITE = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
  return site;
}

/**
 * Starts a fresh server for the run and hands the tests its setup code
 * (CHIPMUNK_E2E_SETUP_CODE), read from the server's own log like an admin would.
 */
export default async function globalSetup() {
  const root = join(import.meta.dirname, "..");
  const site = await startSite(root);
  if (!existsSync(join(root, "apps/web/dist/index.html"))) throw new Error("Build the web app first: bun run build");
  const data = mkdtempSync(join(tmpdir(), "chipmunk-e2e-"));
  const bun = process.env.BUN_BIN ?? "bun";
  const server: ChildProcess = spawn(bun, ["apps/server/src/index.ts"], {
    cwd: root,
    env: { ...process.env, CHIPMUNK_DATA_DIR: data, CHIPMUNK_PORT: "4599", CHIPMUNK_HOST: "127.0.0.1", CHIPMUNK_LOG_FORMAT: "json",
      CHIPMUNK_IMPORT_PRIVATE_URLS: "true" }, // the test site is on 127.0.0.1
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
    site.close();
    rmSync(data, { recursive: true, force: true });
  };
}
