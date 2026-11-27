import { strFromU8, unzipSync } from "fflate";
import { DOMParser } from "linkedom";
import { ImageList } from "./html";
import { type Extracted, ExtractError, imageMarker, imageMime, tidy } from "./types";

/*
 * PowerPoint (.pptx): one section per slide, in order, with the slide's title
 * as a heading, its text as paragraphs and bullets, tables as Markdown tables,
 * pictures where they sit in the shape tree, and the speaker notes.
 */

const MAX_PART = 64 * 1024 * 1024;

type El = Element;
const kids = (el: El | null | undefined, tag?: string) => [...(el?.children ?? [])].filter((c) => !tag || c.tagName === tag) as El[];
const kid = (el: El | null | undefined, tag: string) => kids(el, tag)[0] ?? null;
const all = (el: El | Document, tag: string) => [...el.getElementsByTagName(tag)] as El[];

function parseXml(files: Record<string, Uint8Array>, path: string): Document | null {
  const f = files[path];
  return f ? (new DOMParser().parseFromString(strFromU8(f), "text/xml") as unknown as Document) : null;
}

/** Relationship id → target path, resolved against the part's folder. */
function rels(files: Record<string, Uint8Array>, part: string): Map<string, { target: string; type: string }> {
  const dir = part.slice(0, part.lastIndexOf("/"));
  const doc = parseXml(files, `${dir}/_rels/${part.slice(dir.length + 1)}.rels`);
  const out = new Map<string, { target: string; type: string }>();
  for (const r of doc ? all(doc, "Relationship") : []) {
    const target = r.getAttribute("Target") ?? "";
    out.set(r.getAttribute("Id") ?? "", { target: resolvePath(dir, target), type: r.getAttribute("Type") ?? "" });
  }
  return out;
}

function resolvePath(dir: string, target: string): string {
  if (target.startsWith("/")) return target.slice(1);
  const parts = dir.split("/");
  for (const seg of target.split("/")) {
    if (seg === "..") parts.pop();
    else if (seg !== ".") parts.push(seg);
  }
  return parts.join("/");
}

/** A:p → its text, with line breaks kept. */
function paragraphText(p: El): string {
  let s = "";
  for (const c of kids(p)) {
    if (c.tagName === "a:r" || c.tagName === "a:fld") s += kid(c, "a:t")?.textContent ?? "";
    else if (c.tagName === "a:br") s += "\n";
  }
  return s.trim();
}

function textBody(body: El | null, asTitle: boolean): string[] {
  const out: string[] = [];
  for (const p of kids(body, "a:p")) {
    const text = paragraphText(p);
    if (!text) continue;
    if (asTitle) {
      out.push(text.replace(/\n/g, " "));
      continue;
    }
    const lvl = Number(kid(p, "a:pPr")?.getAttribute("lvl") ?? 0);
    out.push(`${"  ".repeat(lvl)}- ${text.replace(/\n/g, " ")}`);
  }
  return out;
}

function tableMd(tbl: El): string {
  const rows = kids(tbl, "a:tr").map((tr) => kids(tr, "a:tc").map((tc) =>
    kids(kid(tc, "a:txBody"), "a:p").map(paragraphText).join(" ").replace(/\|/g, "\\|")));
  const width = Math.max(0, ...rows.map((r) => r.length));
  if (!width) return "";
  const line = (r: string[]) => `| ${Array.from({ length: width }, (_, i) => r[i] ?? "").join(" | ")} |`;
  return [line(rows[0]!), `| ${Array(width).fill("---").join(" | ")} |`, ...rows.slice(1).map(line)].join("\n");
}

export function extractPptx(bytes: Uint8Array): Extracted {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (f) => f.originalSize <= MAX_PART && (f.name.startsWith("ppt/") || f.name === "docProps/core.xml"),
    });
  } catch (e) {
    throw new ExtractError(`Not a readable .pptx file: ${(e as Error).message}`);
  }
  const pres = parseXml(files, "ppt/presentation.xml");
  if (!pres) throw new ExtractError("Not a .pptx file: ppt/presentation.xml is missing");
  const presRels = rels(files, "ppt/presentation.xml");
  const slidePaths = all(pres, "p:sldId").map((s) => presRels.get(s.getAttribute("r:id") ?? "")?.target).filter((x): x is string => !!x);

  const list = new ImageList();
  const seen = new Map<string, number | null>(); // media path → image index
  const sections: string[] = [];
  let deckTitle: string | null = null;

  slidePaths.forEach((path, n) => {
    const slide = parseXml(files, path);
    if (!slide) return;
    const slideRels = rels(files, path);
    let title: string | null = null;
    const blocks: string[] = [];

    const walk = (tree: El) => {
      for (const shape of kids(tree)) {
        if (shape.tagName === "p:grpSp") walk(shape);
        else if (shape.tagName === "p:sp") {
          const ph = all(shape, "p:ph")[0];
          const isTitle = ["title", "ctrTitle"].includes(ph?.getAttribute("type") ?? "");
          const lines = textBody(kid(shape, "p:txBody"), isTitle);
          if (isTitle && !title && lines.length) title = lines.join(" ");
          else if (lines.length) blocks.push(lines.join("\n"));
        } else if (shape.tagName === "p:pic") {
          const id = all(shape, "a:blip")[0]?.getAttribute("r:embed") ?? "";
          const media = slideRels.get(id)?.target;
          if (!media) continue;
          if (!seen.has(media)) {
            const data = files[media];
            const mime = data ? imageMime(data) : null;
            const alt = (all(shape, "p:cNvPr")[0]?.getAttribute("descr") ?? "").trim();
            seen.set(media, data && mime ? list.add(data, mime, alt) : null);
          }
          const i = seen.get(media);
          if (i !== null && i !== undefined) blocks.push(imageMarker(i));
        } else if (shape.tagName === "p:graphicFrame") {
          const tbl = all(shape, "a:tbl")[0];
          if (tbl) blocks.push(tableMd(tbl));
        }
      }
    };
    const tree = all(slide, "p:spTree")[0];
    if (tree) walk(tree);

    // Speaker notes: the body placeholder of the notes slide.
    const notesPath = [...slideRels.values()].find((r) => r.type.endsWith("/notesSlide"))?.target;
    const notes = notesPath ? parseXml(files, notesPath) : null;
    const noteText = notes
      ? all(notes, "p:sp").filter((sp) => all(sp, "p:ph")[0]?.getAttribute("type") === "body")
        .flatMap((sp) => kids(kid(sp, "p:txBody"), "a:p").map(paragraphText)).filter(Boolean).join("\n")
      : "";

    if (n === 0 && title) deckTitle = title;
    const head = title ? `## ${n + 1}. ${title}` : `## ${n + 1}.`;
    const note = noteText ? noteText.split("\n").map((l) => `> ${l}`).join("\n") : "";
    sections.push([head, ...blocks, note].filter(Boolean).join("\n\n"));
  });

  if (!sections.length) throw new ExtractError("This .pptx has no slides");
  const core = parseXml(files, "docProps/core.xml");
  const metaTitle = core ? all(core, "dc:title")[0]?.textContent?.trim() || null : null;
  const title = metaTitle ?? deckTitle;
  return { title, markdown: tidy(`${title ? `# ${title}\n\n` : ""}${sections.join("\n\n")}`), images: list.images };
}
