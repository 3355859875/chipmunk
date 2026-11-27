import mammoth from "mammoth";
import { ImageList, firstHeading, htmlToMarkdown } from "./html";
import { type Extracted, ExtractError, imageMime } from "./types";

/** Word (.docx): headings, lists, tables and images, in reading order. */
export async function extractDocx(bytes: Uint8Array): Promise<Extracted> {
  const list = new ImageList();
  const pending = new Map<string, number | null>();
  let html: string;
  try {
    const r = await mammoth.convertToHtml({ buffer: Buffer.from(bytes) }, {
      convertImage: mammoth.images.imgElement(async (img) => {
        const data = new Uint8Array(await img.readAsBuffer());
        const mime = imageMime(data);
        const key = `docx-image-${pending.size}`;
        // EMF/WMF and other vector formats are not kept; the alt text stays.
        pending.set(key, mime ? list.add(data, mime, (img as { altText?: string }).altText?.trim() ?? "") : null);
        return { src: key };
      }),
    });
    html = r.value;
  } catch (e) {
    throw new ExtractError(`Not a readable .docx file: ${(e as Error).message}`);
  }
  const markdown = htmlToMarkdown(html, (src) => pending.get(src) ?? null);
  return { title: firstHeading(markdown), markdown, images: list.images };
}
