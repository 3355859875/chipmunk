import { extractImages, extractText, getDocumentProxy } from "unpdf";
import { ImageList } from "./html";
import { encodePng } from "./png";
import { type Extracted, ExtractError, imageMarker, tidy } from "./types";

// Smaller pictures are rules, bullets and logos rather than figures.
const MIN_SIDE = 48;

/**
 * PDF: the text of each page, then that page's pictures. Pages are marked so
 * agents can cite them. Scanned pages have no text layer; their pictures are
 * kept and text recognition comes later (#3).
 */
export async function extractPdf(bytes: Uint8Array): Promise<Extracted> {
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
  try {
    pdf = await getDocumentProxy(new Uint8Array(bytes));
  } catch (e) {
    throw new ExtractError(`Not a readable PDF (damaged or encrypted?): ${(e as Error).message}`);
  }
  try {
    const { text } = await extractText(pdf, { mergePages: false });
    const meta = await pdf.getMetadata().catch(() => null);
    const metaTitle = ((meta?.info as { Title?: string } | undefined)?.Title ?? "").trim() || null;
    const list = new ImageList();
    const seen = new Map<string, number>();
    const pages: string[] = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const body = (text[p - 1] ?? "").split(/\n{2,}/).map((s) => s.trim()).filter(Boolean).join("\n\n");
      const markers: string[] = [];
      const images = await extractImages(pdf, p).catch(() => []);
      for (const img of images) {
        if (img.width < MIN_SIDE || img.height < MIN_SIDE) continue;
        const channels = Math.round(img.data.length / (img.width * img.height));
        if (![1, 2, 3, 4].includes(channels)) continue;
        const png = encodePng(img.width, img.height, img.data, channels as 1 | 2 | 3 | 4);
        const key = Bun.hash(png).toString();
        if (!seen.has(key)) seen.set(key, list.add(png, "image/png", ""));
        markers.push(imageMarker(seen.get(key)!));
      }
      const parts = [pdf.numPages > 1 ? `*第 ${p} 页*` : "", body, ...markers].filter(Boolean);
      if (parts.length) pages.push(parts.join("\n\n"));
    }
    const firstLine = (text[0] ?? "").split("\n").map((s) => s.trim()).find(Boolean) ?? null;
    return { title: metaTitle ?? firstLine?.slice(0, 200) ?? null, markdown: tidy(pages.join("\n\n")), images: list.images };
  } finally {
    await (pdf as unknown as { destroy?: () => Promise<void> }).destroy?.().catch(() => {});
  }
}
