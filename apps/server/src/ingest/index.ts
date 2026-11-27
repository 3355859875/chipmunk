import { extractDocx } from "./docx";
import { firstHeading } from "./html";
import { extractPdf } from "./pdf";
import { extractPptx } from "./pptx";
import { type Extracted, ExtractError, type SourceType, imageMime, tidy } from "./types";
import { extractHtmlFile } from "./web";

export { ExtractError } from "./types";
export type { Extracted, SourceType } from "./types";

/** File types we take, by extension; the MIME type is what we store the original as. */
export const IMPORT_TYPES: Record<string, { source: SourceType; mime: string }> = {
  md: { source: "markdown", mime: "text/markdown" },
  markdown: { source: "markdown", mime: "text/markdown" },
  txt: { source: "text", mime: "text/plain" },
  docx: { source: "docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
  pptx: { source: "pptx", mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation" },
  pdf: { source: "pdf", mime: "application/pdf" },
  html: { source: "html", mime: "text/html" },
  htm: { source: "html", mime: "text/html" },
  png: { source: "image", mime: "image/png" },
  jpg: { source: "image", mime: "image/jpeg" },
  jpeg: { source: "image", mime: "image/jpeg" },
  gif: { source: "image", mime: "image/gif" },
  webp: { source: "image", mime: "image/webp" },
};

export const IMPORT_EXTENSIONS = Object.keys(IMPORT_TYPES);

/** Why a type is refused, when there is something useful to say. */
export function refusalHint(ext: string): string {
  if (["doc", "ppt", "xls"].includes(ext)) return `Old .${ext} files are not supported; save as .${ext}x and upload again`;
  if (["xlsx", "csv"].includes(ext)) return "Spreadsheets are not imported";
  if (ext === "svg") return "SVG images are not accepted; export a PNG";
  return `Supported: ${IMPORT_EXTENSIONS.map((e) => "." + e).join(" ")}`;
}

export const extensionOf = (name: string) => name.match(/\.([A-Za-z0-9]+)$/)?.[1]?.toLowerCase() ?? "";

/** Text, Markdown or Word / PowerPoint / PDF / HTML → Markdown and images. Images become a document of their own. */
export async function extractFile(source: SourceType, bytes: Uint8Array): Promise<Extracted> {
  switch (source) {
    case "markdown":
    case "text": {
      const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes).replace(/^﻿/, "");
      return { title: source === "markdown" ? firstHeading(text) : null, markdown: text, images: [] };
    }
    case "docx": return extractDocx(bytes);
    case "pptx": return extractPptx(bytes);
    case "pdf": return extractPdf(bytes);
    case "html": return extractHtmlFile(bytes);
    case "image": {
      const mime = imageMime(bytes);
      if (!mime) throw new ExtractError("Not a PNG, JPEG, GIF or WebP image");
      return { title: null, markdown: tidy(""), images: [{ data: bytes, mime, alt: "" }] };
    }
    default:
      throw new ExtractError(`Cannot import ${source}`);
  }
}
