import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { DocumentFull, Graph, ImportResult } from "@chipmunk/sdk";
import { isPrivateAddress } from "../src/ingest/fetch";
import { encodePng } from "../src/ingest/png";
import { extractWebPage } from "../src/ingest/web";
import { filePath } from "../src/store/files";
import { Browser, keyClient, withAdmin } from "./helpers";

const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", name));

function form(name: string, bytes: Uint8Array, title?: string) {
  const f = new FormData();
  f.set("file", new File([new Uint8Array(bytes)], name));
  if (title) f.set("title", title);
  return f;
}

async function setup(overrides = {}) {
  const s = await withAdmin(overrides);
  await s.admin.call("POST", "/api/kbs", { slug: "ops", name: "Ops" });
  const upload = async (name: string, bytes: Uint8Array = fixture(name), title?: string) =>
    s.admin.call("POST", "/api/kbs/ops/docs", form(name, bytes, title)) as Promise<{ status: number; body: ImportResult & { error?: string; message?: string } }>;
  const get = async (id: string) => (await s.admin.call("GET", `/api/docs/${id}`)).body.doc as DocumentFull;
  return { ...s, upload, get };
}

const linkTo = (id: string) => new RegExp(`\\[图 \\d+[^\\]]*\\]\\(/doc/${id}\\)`);

describe("importing files", () => {
  test("Word: headings, lists, tables, and the picture as a linked image document", async () => {
    const { upload, get, deps } = await setup();
    const r = await upload("inspection.docx");
    expect(r.status).toBe(201);
    expect(r.body.doc).toMatchObject({ title: "Inverter inspection", kind: "note", sourceType: "docx", filename: "inspection.docx" });
    expect(r.body.doc.file?.mime).toContain("wordprocessingml");
    expect(r.body.images).toHaveLength(1);
    const img = r.body.images[0]!;
    expect(img).toMatchObject({ kind: "image", parentId: r.body.doc.id, title: "Inverter inspection · 图 1", file: { mime: "image/png" } });

    const doc = await get(r.body.doc.id);
    expect(doc.content).toContain("# Inverter inspection");
    expect(doc.content).toContain("- Wear gloves");
    expect(doc.content).toContain("| Temperature | 65 C |");
    expect(doc.content).toMatch(linkTo(img.id));
    // The picture's link sits between the paragraphs it stood between.
    const at = doc.content.search(linkTo(img.id));
    expect(doc.content.indexOf("Open the cabinet")).toBeLessThan(at);
    expect(doc.content.indexOf("The chart above")).toBeGreaterThan(at);

    const imgDoc = await get(img.id);
    expect(imgDoc.content).toContain(`](/api/docs/${img.id}/file)`);
    expect(imgDoc.content).toContain(`(/doc/${r.body.doc.id})`);
    expect(existsSync(filePath(deps.config.dataDir, Bun.SHA256.hash(fixture("chart.png"), "hex")))).toBe(true);
  });

  test("PowerPoint: a section per slide with its title, bullets, picture and notes", async () => {
    const { upload, get } = await setup();
    const r = await upload("review.pptx");
    expect(r.status).toBe(201);
    expect(r.body.doc.title).toBe("Quarterly review");
    expect(r.body.images).toHaveLength(1);
    const md = (await get(r.body.doc.id)).content;
    expect(md).toContain("## 1. Quarterly review");
    expect(md).toContain("- Output up 12%");
    expect(md).toContain("> Mention the storm in March.");
    expect(md).toContain("## 2. Network diagram");
    expect(md.indexOf("## 2.")).toBeLessThan(md.search(linkTo(r.body.images[0]!.id)));
  });

  test("PDF: text by page and the page's picture", async () => {
    const { upload, get } = await setup();
    const r = await upload("manual.pdf");
    expect(r.status).toBe(201);
    expect(r.body.images).toHaveLength(1);
    expect(r.body.images[0]!.file?.mime).toBe("image/png");
    const md = (await get(r.body.doc.id)).content;
    expect(md).toContain("Always isolate the device");
    expect(md).toContain("*第 2 页*");
    expect(md.indexOf("*第 2 页*")).toBeLessThan(md.search(linkTo(r.body.images[0]!.id)));
  });

  test("an image on its own is one image document", async () => {
    const { upload, admin, app } = await setup();
    const r = await upload("chart.png");
    expect(r.status).toBe(201);
    expect(r.body.doc).toMatchObject({ kind: "image", title: "chart", parentId: null, sourceType: "image" });
    expect(r.body.images).toEqual([]);
    const file = await app.request(`http://chipmunk.test/api/docs/${r.body.doc.id}/file`, { headers: { host: "chipmunk.test", cookie: admin.cookie } });
    expect(file.status).toBe(200);
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(new Uint8Array(fixture("chart.png")));
  });

  test("the stored file downloads with safe headers", async () => {
    const { upload, app, admin } = await setup();
    const r = await upload("inspection.docx");
    const res = await app.request(`http://chipmunk.test/api/docs/${r.body.doc.id}/file`, { headers: { host: "chipmunk.test", cookie: admin.cookie } });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toStartWith("attachment;");
    expect(res.headers.get("content-security-policy")).toContain("sandbox");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array(fixture("inspection.docx")));
    const img = await app.request(`http://chipmunk.test/api/docs/${r.body.images[0]!.id}/file`, { headers: { host: "chipmunk.test", cookie: admin.cookie } });
    expect(img.headers.get("content-type")).toBe("image/png");
    expect(img.headers.get("content-disposition")).toStartWith("inline;");
  });

  test("the same file twice is imported once", async () => {
    const { upload, admin } = await setup();
    const first = await upload("inspection.docx");
    const again = await upload("inspection.docx", fixture("inspection.docx"), "another name");
    expect(again.status).toBe(200);
    expect(again.body.duplicate).toBe(true);
    expect(again.body.doc.id).toBe(first.body.doc.id);
    expect(again.body.images.map((d) => d.id)).toEqual(first.body.images.map((d) => d.id));
    expect((await admin.call("GET", "/api/kbs/ops")).body.kb.docCount).toBe(1); // images are not counted as documents
  });

  test("deleting the document deletes its images and the files nothing needs", async () => {
    const { upload, admin, deps } = await setup();
    const r = await upload("inspection.docx");
    const docSha = Bun.SHA256.hash(fixture("inspection.docx"), "hex");
    expect(existsSync(filePath(deps.config.dataDir, docSha))).toBe(true);
    expect((await admin.call("DELETE", `/api/docs/${r.body.doc.id}`)).status).toBe(200);
    expect((await admin.call("GET", `/api/docs/${r.body.images[0]!.id}`)).status).toBe(404);
    expect(existsSync(filePath(deps.config.dataDir, docSha))).toBe(false);
    expect(deps.db.query("SELECT COUNT(*) AS n FROM files").get()).toEqual({ n: 0 });
  });

  test("graph: images are image nodes linked to their document; search skips them", async () => {
    const { upload, admin } = await setup();
    const r = await upload("inspection.docx");
    const g = (await admin.call("GET", "/api/graph?kb=ops")).body as Graph;
    const img = g.nodes.find((n) => n.id === r.body.images[0]!.id);
    expect(img?.kind).toBe("image");
    expect(g.nodes.find((n) => n.id === r.body.doc.id)?.kind).toBe("note");
    expect(g.links).toContainEqual({ source: r.body.doc.id, target: img!.id });
    const hits = (await admin.call("GET", "/api/search?q=Inverter")).body.hits;
    expect(hits.map((h: { docId: string }) => h.docId)).toEqual([r.body.doc.id]);
  });

  test("refused: unknown types, old Office files, damaged files, files over the limit", async () => {
    const { upload } = await setup({ maxUploadBytes: 1024 });
    expect((await upload("data.xlsx", new Uint8Array([1, 2, 3]))).body.error).toBe("unsupported_type");
    const old = await upload("old.doc", new Uint8Array([1, 2, 3]));
    expect(old.body.message).toContain(".docx");
    const bad = await upload("broken.pdf", new TextEncoder().encode("not a pdf"));
    expect(bad.status).toBe(422);
    expect(bad.body.error).toBe("extract_failed");
    expect((await upload("inspection.docx")).status).toBe(413);
  });

  test("Markdown and text files still work as before; a read key cannot import", async () => {
    const { upload, admin, app } = await setup();
    const r = await upload("note.md", new TextEncoder().encode("# 应急预案\n\n见 [[故障处理]]"));
    expect(r.status).toBe(201);
    expect(r.body.doc).toMatchObject({ title: "应急预案", sourceType: "markdown", file: null });
    const key = (await admin.call("POST", "/api/keys", { name: "r", scope: "read" })).body.key;
    expect((await keyClient(app, key)("POST", "/api/kbs/ops/docs", { content: "x" })).status).toBe(403);
  });
});

describe("importing web pages", () => {
  let site: ReturnType<typeof Bun.serve>;
  const png = encodePng(64, 64, new Uint8Array(64 * 64 * 3).fill(120), 3);
  let seed = 1;
  const pixels = new Uint8Array(16 * 16 * 3);
  for (let i = 0; i < pixels.length; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    pixels[i] = seed >>> 24;
  }
  const largerPng = encodePng(16, 16, pixels, 3);
  beforeAll(() => {
    site = Bun.serve({
      port: 0, hostname: "127.0.0.1",
      fetch(req) {
        const path = new URL(req.url).pathname;
        if (path === "/pic.png") return new Response(new Uint8Array(png), { headers: { "content-type": "image/png" } });
        if (path === "/larger.png") return new Response(new Uint8Array(largerPng), { headers: { "content-type": "image/png" } });
        if (path === "/budget") return new Response(`<!doctype html><html><body><h1>Budget</h1><p>Pictures:</p>
          <img src="data:image/png;base64,${Buffer.from(png).toString("base64")}" alt="inline">
          <img src="/larger.png" alt="remote"></body></html>`, { headers: { "content-type": "text/html" } });
        if (path === "/old") return Response.redirect("/page", 302);
        if (path === "/page") {
          const filler = "<p>巡检时先断开逆变器的直流侧，再打开柜门，并记录每台设备的温度和告警信息。</p>".repeat(6);
          return new Response(`<!doctype html><html><head><title>巡检规程 - 内网</title></head><body>
            <nav>首页 | 关于</nav><article><h1>巡检规程</h1>${filler}<img src="/pic.png" alt="柜门示意">
            <p>完成后在系统里登记。</p></article><footer>版权所有</footer></body></html>`, { headers: { "content-type": "text/html; charset=utf-8" } });
        }
        return new Response("nope", { status: 404 });
      },
    });
  });
  afterAll(() => site.stop(true));
  const base = () => `http://127.0.0.1:${site.port}`;

  test("a page becomes Markdown with its picture, and keeps its address", async () => {
    const { admin, get } = await setup({ importPrivateUrls: true });
    const r = await admin.call("POST", "/api/kbs/ops/docs/from-url", { url: `${base()}/old` });
    expect(r.status).toBe(201);
    expect(r.body.doc).toMatchObject({ sourceType: "web", sourceUrl: `${base()}/page`, file: { mime: "text/html" } });
    expect(r.body.doc.title).toBe("巡检规程"); // the article's heading, not "巡检规程 - 内网"
    expect(r.body.images).toHaveLength(1);
    const md = (await get(r.body.doc.id)).content;
    expect(md).toContain("断开逆变器的直流侧");
    expect(md).toMatch(/\[图 1：柜门示意\]\(\/doc\//);
    expect(md).not.toContain("版权所有");
  });

  test("private addresses are refused unless the server allows them", async () => {
    const { admin } = await setup();
    const r = await admin.call("POST", "/api/kbs/ops/docs/from-url", { url: `${base()}/page` });
    expect(r.status).toBe(400);
    expect(r.body.error).toBe("url_not_allowed");
    expect((await admin.call("POST", "/api/kbs/ops/docs/from-url", { url: "file:///etc/passwd" })).body.error).toBe("url_not_allowed");
  });

  test("pages that are not there, or not pages", async () => {
    const { admin } = await setup({ importPrivateUrls: true });
    expect((await admin.call("POST", "/api/kbs/ops/docs/from-url", { url: `${base()}/missing` })).body.error).toBe("fetch_failed");
    expect((await admin.call("POST", "/api/kbs/ops/docs/from-url", { url: `${base()}/pic.png` })).body.error).toBe("extract_failed");
  });

  test("inline and remote pictures share the same image budget", async () => {
    // Either image fits by itself, but together they exceed the budget.
    const maxBytes = Math.max(700, largerPng.length);
    expect(png.length + largerPng.length).toBeGreaterThan(maxBytes);
    const page = await extractWebPage(`${base()}/budget`, { allowPrivate: true, maxBytes });
    expect(page.images).toHaveLength(1);
    expect(page.images[0]!.alt).toBe("inline");
    expect(page.markdown).toContain("[remote]");
  });

  test("which addresses count as private", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1", "0.0.0.0"]) {
      expect(isPrivateAddress(ip)).toBe(true);
    }
    for (const ip of ["8.8.8.8", "1.1.1.1", "2606:4700::1111", "172.32.0.1"]) expect(isPrivateAddress(ip)).toBe(false);
  });
});

void Browser;
