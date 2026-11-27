/** Where a document came from. */
export type SourceType = "markdown" | "text" | "docx" | "pptx" | "pdf" | "html" | "web" | "image";

export interface ExtractedImage {
  data: Uint8Array;
  mime: string;
  /** Alt text or caption from the source, if it had one. */
  alt: string;
}

/**
 * What an extractor gives back: Markdown in which each image's place is
 * marked with imageMarker(i), and the images themselves. The importer turns
 * each image into a document of its own and each marker into a link to it.
 */
export interface Extracted {
  title: string | null;
  markdown: string;
  images: ExtractedImage[];
}

/** Stands where image `i` was; never produced by ordinary text. */
export const imageMarker = (i: number) => `⟦chipmunk-image:${i}⟧`;
export const IMAGE_MARKER_RE = /⟦chipmunk-image:(\d+)⟧/g;

/** A file is damaged, encrypted, or not what its name says. */
export class ExtractError extends Error {}

/** Raster formats we keep. SVG is left out on purpose: it can carry scripts. */
export function imageMime(b: Uint8Array): string | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return "image/gif";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  return null;
}

export const EXT_OF: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };

/** Tidy Markdown: no runs of blank lines, no trailing spaces, one newline at the end. */
export const tidy = (md: string) =>
  md.replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim() + "\n";
