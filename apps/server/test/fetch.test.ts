import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createServer, type Server, type IncomingMessage } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { Readable } from "node:stream";
import type { TLSSocket } from "node:tls";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { FetchFailed, FetchRefused, isPrivateAddress, safeFetch } from "../src/ingest/fetch";

const local = { address: "127.0.0.1", family: 4 as const };
const opts = { allowPrivate: true, maxBytes: 1024, timeoutMs: 1000 };

describe("safe web fetching", () => {
  let site: Server;
  let port: number;
  let requests: string[];
  beforeAll(async () => {
    requests = [];
    site = createServer((req, res) => {
      requests.push(`${req.headers.host}${req.url}`);
      if (req.url === "/redirect") return res.writeHead(302, { location: "/ok" }).end();
      if (req.url === "/to-private") return res.writeHead(302, { location: "http://[::ffff:127.0.0.1]/" }).end();
      if (req.url === "/bad-redirect") return res.writeHead(302, { location: "http://[" }).end();
      if (req.url === "/loop") return res.writeHead(302, { location: "/loop" }).end();
      if (req.url === "/gzip") return res.writeHead(200, { "content-encoding": "gzip" }).end(gzipSync("a".repeat(4096)));
      if (req.url === "/chunked") { res.writeHead(200); res.write("a".repeat(600)); return res.end("b".repeat(600)); }
      if (req.url === "/stall") { res.writeHead(200, { "content-encoding": "gzip" }); res.write(gzipSync("a")); return; }
      return res.writeHead(200, { "content-type": "text/html" }).end("OK");
    });
    await new Promise<void>((resolve) => site.listen(0, "127.0.0.1", resolve));
    port = (site.address() as AddressInfo).port;
  });
  afterAll(() => site.close());

  test("classifies IPv4, canonical IPv6 mapped forms and reserved ranges", () => {
    for (const ip of ["::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:a9fe:a9fe", "::ffff:8.8.8.8", "::1", "::", "fd00::1", "fe80::1", "ff02::1", "64:ff9b::a00:1", "2002:7f00:1::", "2001:db8::1", "2001::1", "3fff::1", "192.0.2.1", "198.51.100.1", "203.0.113.1", "not-an-ip"]) {
      expect(isPrivateAddress(ip)).toBe(true);
    }
    for (const ip of ["8.8.8.8", "1.1.1.1", "172.32.0.1", "192.0.3.1", "2606:4700::1111", "2001:4860:4860::8888"]) expect(isPrivateAddress(ip)).toBe(false);
  });

  test("connects only to the resolved address, retaining the original Host", async () => {
    let resolutions = 0;
    const resolve = async () => { resolutions++; return resolutions === 1 ? [local] : [{ address: "127.0.0.2", family: 4 as const }]; };
    const result = await safeFetch(`http://rebind.invalid:${port}/ok`, opts, resolve);
    expect(new TextDecoder().decode(result.bytes)).toBe("OK");
    expect(requests.at(-1)).toBe(`rebind.invalid:${port}/ok`);
    expect(resolutions).toBe(1);
  });

  test("rejects any private DNS answer before opening a connection", async () => {
    const count = requests.length;
    await expect(safeFetch(`http://mixed.invalid:${port}/ok`, { ...opts, allowPrivate: false }, async () => [
      { address: "8.8.8.8", family: 4 }, local,
    ])).rejects.toBeInstanceOf(FetchRefused);
    expect(requests.length).toBe(count);
    await expect(safeFetch("http://[::ffff:127.0.0.1]/", { ...opts, allowPrivate: false })).rejects.toBeInstanceOf(FetchRefused);
  });

  test("resolves again on redirects and rechecks the destination", async () => {
    let resolutions = 0;
    const result = await safeFetch(`http://redirect.invalid:${port}/redirect`, opts, async () => { resolutions++; return [local]; });
    expect(result.url).toBe(`http://redirect.invalid:${port}/ok`);
    expect(resolutions).toBe(2);
    await expect(safeFetch(`http://127.0.0.1:${port}/loop`, opts)).rejects.toThrow("Too many redirects");
    await expect(safeFetch(`http://127.0.0.1:${port}/bad-redirect`, opts)).rejects.toBeInstanceOf(FetchFailed);
  });

  test("rejects a redirected private destination before connecting", async () => {
    let connections = 0;
    const redirect = Readable.from([]) as IncomingMessage;
    redirect.statusCode = 302;
    redirect.headers = { location: `http://[::ffff:127.0.0.1]:${port}/ok` };
    await expect(safeFetch("http://public.invalid/", { ...opts, allowPrivate: false },
      async () => [{ address: "8.8.8.8", family: 4 }],
      async () => { connections++; return redirect; },
    )).rejects.toBeInstanceOf(FetchRefused);
    expect(connections).toBe(1);
    await expect(safeFetch("file:///etc/passwd", opts)).rejects.toBeInstanceOf(FetchRefused);
    await expect(safeFetch("http://user:pass@example.com/", opts)).rejects.toBeInstanceOf(FetchRefused);
  });

  test("enforces decoded and streamed size limits", async () => {
    await expect(safeFetch(`http://127.0.0.1:${port}/chunked`, opts)).rejects.toThrow("larger than the limit");
    await expect(safeFetch(`http://127.0.0.1:${port}/gzip`, opts)).rejects.toThrow("larger than the limit");
    const result = await safeFetch(`http://127.0.0.1:${port}/gzip`, { ...opts, maxBytes: 5000 });
    expect(result.bytes.length).toBe(4096);
  });

  test("times out during DNS resolution and during a compressed response", async () => {
    await expect(safeFetch("http://slow.invalid/", { ...opts, timeoutMs: 50 }, () => new Promise(() => {}))).rejects.toBeInstanceOf(FetchFailed);
    await expect(safeFetch(`http://127.0.0.1:${port}/stall`, { ...opts, timeoutMs: 100 })).rejects.toBeInstanceOf(FetchFailed);
  });
});

test("HTTPS preserves SNI and verifies the original hostname against the certificate", async () => {
  // This certificate and key are public, test-only fixtures, never production credentials.
  const cert = join(import.meta.dir, "fixtures/fetch-test-cert.pem");
  const key = join(import.meta.dir, "fixtures/fetch-test-key.pem");
  let sni = "";
  let host = "";
  const site = createHttpsServer({ cert: readFileSync(cert), key: readFileSync(key) }, (req, res) => {
    sni = (req.socket as TLSSocket).servername || "";
    host = req.headers.host ?? "";
    res.end("secure");
  });
  await new Promise<void>((resolve) => site.listen(0, "127.0.0.1", resolve));
  const port = (site.address() as AddressInfo).port;
  const moduleUrl = pathToFileURL(join(import.meta.dir, "../src/ingest/fetch.ts")).href;
  const script = `import { safeFetch } from ${JSON.stringify(moduleUrl)};
    try {
      const r = await safeFetch(process.env.TEST_URL, { allowPrivate: true, maxBytes: 1024, timeoutMs: 3000 },
        async () => [{ address: "127.0.0.1", family: 4 }]);
      console.log(new TextDecoder().decode(r.bytes));
    } catch (e) { console.error(e.message); process.exitCode = 1; }`;
  const run = async (name: string) => {
    const child = Bun.spawn([process.execPath, "-e", script], {
      env: { ...process.env, NODE_EXTRA_CA_CERTS: cert, TEST_URL: `https://${name}:${port}/` },
      stdout: "pipe", stderr: "pipe",
    });
    const [code, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
    return { code, stdout, stderr };
  };
  try {
    const success = await run("import.test");
    expect(success.code).toBe(0);
    expect(success.stdout.trim()).toBe("secure");
    expect(sni).toBe("import.test");
    expect(host).toBe(`import.test:${port}`);
    const wrong = await run("wrong.test");
    expect(wrong.code).toBe(1);
    expect(wrong.stderr).toMatch(/certificate|hostname|altname/i);
  } finally {
    site.close();
  }
});
