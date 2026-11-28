import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import { safeFetch } from "./fetch";
import { ImageList, htmlToMarkdown } from "./html";
import { type Extracted, ExtractError, imageMime, tidy } from "./types";

const MAX_IMAGES = 60;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

function decodeHtml(bytes: Uint8Array, contentType: string): string {
  const declared = contentType.match(/charset=([\w-]+)/i)?.[1]
    ?? new TextDecoder("latin1").decode(bytes.slice(0, 2048)).match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1]
    ?? "utf-8";
  try {
    return new TextDecoder(declared.toLowerCase()).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

/** The main content of an HTML page (Readability), links made absolute against `base`. */
function article(html: string, base: string | null) {
  const { document } = parseHTML(html);
  if (base) {
    for (const el of document.querySelectorAll("[src]")) {
      try { el.setAttribute("src", new URL(el.getAttribute("src")!, base).toString()); } catch { /* leave it */ }
    }
    for (const el of document.querySelectorAll("a[href]")) {
      try { el.setAttribute("href", new URL(el.getAttribute("href")!, base).toString()); } catch { /* leave it */ }
    }
  }
  const pageTitle = document.querySelector("title")?.textContent?.trim() || null;
  const parsed = new Readability(document as unknown as Document, { charThreshold: 200 }).parse();
  return {
    title: parsed?.title?.trim() || pageTitle,
    html: parsed?.content ?? document.querySelector("body")?.innerHTML ?? html,
  };
}

/**
 * Turns HTML into Markdown and fetches its pictures with `getImage`
 * (null = leave the picture out, keep its alt text).
 */
async function convert(html: string, base: string | null, getImage: (src: string) => Promise<Uint8Array | null>): Promise<Extracted> {
  const a = article(html, base);
  // First pass: which images, in order. Then fetch them, then convert for real.
  const wanted: { src: string; alt: string }[] = [];
  htmlToMarkdown(a.html, (src, alt) => {
    if (wanted.length < MAX_IMAGES && !wanted.some((w) => w.src === src)) wanted.push({ src, alt });
    return null;
  });
  const list = new ImageList();
  const index = new Map<string, number>();
  for (const w of wanted) {
    const data = await getImage(w.src).catch(() => null);
    const mime = data && imageMime(data);
    if (data && mime) index.set(w.src, list.add(data, mime, w.alt));
  }
  const markdown = htmlToMarkdown(a.html, (src) => index.get(src) ?? null);
  if (!markdown.trim()) throw new ExtractError("The page has no readable text");
  // "Rollback - Ops wiki" → "Rollback" when the article's own heading says so.
  const heading = markdown.match(/^#{1,3}\s+(.+?)\s*#*\s*$/m)?.[1]?.trim();
  const title = heading && a.title && a.title !== heading && a.title.includes(heading) ? heading : a.title;
  return { title, markdown: tidy(markdown), images: list.images };
}

function dataUri(src: string): Uint8Array | null {
  const m = src.match(/^data:image\/(png|jpeg|gif|webp);base64,(.+)$/i);
  return m ? new Uint8Array(Buffer.from(m[2]!, "base64")) : null;
}

/** An .html file someone uploaded: its pictures can only come from data: URIs. */
export function extractHtmlFile(bytes: Uint8Array): Promise<Extracted> {
  return convert(decodeHtml(bytes, ""), null, async (src) => dataUri(src));
}

/** A web page by URL, with its pictures. */
export async function extractWebPage(url: string, opts: { allowPrivate: boolean; maxBytes: number }) {
  const page = await safeFetch(url, { ...opts, maxBytes: Math.min(opts.maxBytes, 10 * 1024 * 1024), accept: "text/html,application/xhtml+xml" });
  if (!/html/i.test(page.contentType)) throw new ExtractError(`Not a web page (content-type ${page.contentType || "unknown"})`);
  // All of a page's pictures together stay within the upload limit.
  let budget = opts.maxBytes;
  const extracted = await convert(decodeHtml(page.bytes, page.contentType), page.url, async (src) => {
    const inline = dataUri(src);
    if (inline) {
      if (inline.length > MAX_IMAGE_BYTES || inline.length > budget) return null;
      budget -= inline.length;
      return inline;
    }
    if (!/^https?:/i.test(src) || budget <= 0) return null;
    const img = await safeFetch(src, { allowPrivate: opts.allowPrivate, maxBytes: Math.min(MAX_IMAGE_BYTES, budget), timeoutMs: 15_000, accept: "image/*" });
    budget -= img.bytes.length;
    return img.bytes;
  });
  return { ...extracted, finalUrl: page.url, html: page.bytes };
}
