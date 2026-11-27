import TurndownService from "turndown";
import { type ExtractedImage, imageMarker, tidy } from "./types";

/**
 * HTML → Markdown. Each <img> becomes an image marker when `image(src, alt)`
 * hands back an index for it, else its alt text in brackets.
 */
export function htmlToMarkdown(html: string, image: (src: string, alt: string) => number | null): string {
  const td = new TurndownService({ headingStyle: "atx", codeBlockStyle: "fenced", bulletListMarker: "-", emDelimiter: "*" });
  td.remove(["script", "style", "noscript", "iframe", "form", "button", "input", "select", "textarea"]);
  td.addRule("image", {
    filter: "img",
    replacement: (_content, node) => {
      const el = node as HTMLElement;
      const alt = (el.getAttribute("alt") ?? "").trim();
      const i = image(el.getAttribute("src") ?? "", alt);
      return i === null ? (alt ? `[${alt}]` : "") : imageMarker(i);
    },
  });
  // "- item" rather than Turndown's "-   item".
  td.addRule("listItem", {
    filter: "li",
    replacement: (content, node) => {
      const el = node as HTMLElement;
      const parent = el.parentNode as HTMLElement | null;
      let prefix = "- ";
      if (parent?.nodeName === "OL") {
        const start = Number(parent.getAttribute("start") ?? 1);
        prefix = `${start + Array.prototype.indexOf.call(parent.children, el)}. `;
      }
      const body = content.replace(/^\n+/, "").replace(/\n+$/, "\n").replace(/\n/gm, "\n" + " ".repeat(prefix.length));
      return prefix + body + (el.nextSibling && !/\n$/.test(body) ? "\n" : "");
    },
  });
  // Tables become GFM tables; cells keep their text only.
  td.addRule("table", {
    filter: "table",
    replacement: (_content, node) => {
      // Turndown's own DOM gives array-likes, not iterables.
      const rows = Array.from((node as HTMLElement).querySelectorAll("tr")).map((tr) =>
        Array.from(tr.querySelectorAll("th,td")).map((c) => (c.textContent ?? "").replace(/\s+/g, " ").trim().replace(/\|/g, "\\|")));
      const width = Math.max(0, ...rows.map((r) => r.length));
      if (!width) return "";
      const line = (r: string[]) => `| ${Array.from({ length: width }, (_, i) => r[i] ?? "").join(" | ")} |`;
      return `\n\n${line(rows[0]!)}\n| ${Array(width).fill("---").join(" | ")} |\n${rows.slice(1).map(line).join("\n")}\n\n`;
    },
  });
  // Turndown escapes brackets; [[links]] written in the source should still link.
  return tidy(td.turndown(html).replace(/\\\[\\\[([^\]\n]+?)\\\]\\\]/g, (_, x: string) => `[[${x.replace(/\\(.)/g, "$1")}]]`));
}

/** Collects images as an extractor meets them, so each gets one index. */
export class ImageList {
  readonly images: ExtractedImage[] = [];
  add(data: Uint8Array, mime: string, alt: string): number {
    this.images.push({ data, mime, alt });
    return this.images.length - 1;
  }
}

/** The first "# heading" of some Markdown. */
export const firstHeading = (md: string) => md.match(/^#\s+(.+?)\s*#*\s*$/m)?.[1]?.trim() || null;
