import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { parseArgs } from "node:util";
import { ChipmunkClient, ChipmunkError, type ImportResult, type KeyScope } from "@chipmunk/sdk";
import { clear, load, normalizeServer, resolveAuth, save } from "./config";
import { loginWithBrowser, loginWithDevice } from "./login";
import { looksHeadless } from "./open";
import { AGENT_DIRS, SKILL_MD, detectedAgents, installSkill } from "./skill";

export const VERSION = "0.1.0";

export interface IO {
  out: (s: string) => void;
  err: (s: string) => void;
  env: Record<string, string | undefined>;
  open: (url: string) => Promise<boolean>;
  readStdin: () => Promise<string>;
  fetch?: typeof fetch;
}

/** Exit codes: 0 ok, 1 failed, 2 bad usage, 3 not signed in. */
export class Exit extends Error {
  constructor(public code: number, message: string) {
    super(message);
  }
}

const HELP = `chipmunk ${VERSION} — talk to a Chipmunk knowledge base

Usage:
  chipmunk login [--server URL] [--device] [--scope read|write] [--kb SLUG,SLUG] [--expires DAYS]
                 [--name NAME] [--no-browser]
  chipmunk logout                       revoke this machine's key and forget it
  chipmunk whoami                       who the saved key belongs to
  chipmunk kb list                      knowledge bases you can read
  chipmunk docs <kb>                    documents in a knowledge base
  chipmunk search <query> [--kb SLUG] [--limit N]
  chipmunk get <doc-id>                 a whole document
  chipmunk add <file|-> --kb SLUG [--title T]   Markdown, text, .docx, .pptx, .pdf, .html or an image
  chipmunk add --url URL --kb SLUG [--title T]  a web page
  chipmunk skill install [--agent claude|codex|agents|all] [--dir PATH]
  chipmunk skill show                   print the Agent Skill

Every command takes --json. Environment: CHIPMUNK_SERVER, CHIPMUNK_API_KEY, CHIPMUNK_CONFIG.`;

const OPTIONS = {
  server: { type: "string" },
  device: { type: "boolean" },
  scope: { type: "string" },
  name: { type: "string" },
  "no-browser": { type: "boolean" },
  kb: { type: "string" },
  limit: { type: "string" },
  expires: { type: "string" },
  title: { type: "string" },
  url: { type: "string" },
  agent: { type: "string" },
  dir: { type: "string" },
  json: { type: "boolean" },
  help: { type: "boolean", short: "h" },
  version: { type: "boolean", short: "v" },
} as const;

export async function run(argv: string[], io: IO): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
  } catch (e) {
    io.err(`${(e as Error).message}\n\n${HELP}`);
    return 2;
  }
  const { values: f, positionals: [cmd, ...rest] } = parsed;
  const json = (v: unknown) => io.out(JSON.stringify(v, null, 2));

  if (f.version) return io.out(VERSION), 0;
  if (f.help || !cmd || cmd === "help") return io.out(HELP), 0;

  const client = () => {
    const { server, apiKey } = resolveAuth(io.env);
    if (!server || !apiKey) throw new Exit(3, "Not signed in. Run: chipmunk login --server <url>");
    return new ChipmunkClient({ server, apiKey, fetch: io.fetch });
  };

  try {
    switch (cmd) {
      case "login": {
        const raw = f.server ?? io.env.CHIPMUNK_SERVER ?? load(io.env)?.server;
        if (!raw) throw new Exit(2, "Which server? Run: chipmunk login --server http://<host>:4517");
        const server = normalizeServer(raw);
        const scope = (f.scope ?? "read") as KeyScope;
        if (scope !== "read" && scope !== "write") throw new Exit(2, "--scope must be read or write");
        const kbs = f.kb ? f.kb.split(",").map((s) => s.trim()).filter(Boolean) : undefined;
        const ttlDays = f.expires === undefined ? undefined : Number(f.expires);
        if (ttlDays !== undefined && (!Number.isInteger(ttlDays) || ttlDays < 1)) throw new Exit(2, "--expires is a number of days, 1 or more");

        const health = await new ChipmunkClient({ server, fetch: io.fetch }).health().catch(() => null);
        if (health?.name !== "chipmunk") throw new Exit(1, `No Chipmunk server answers at ${server}`);

        const device = f.device || looksHeadless(io.env);
        if (device && !f.device) io.err("No browser here (SSH or no display), so using a device code. Pass --device to skip this note.");
        const opts = {
          server, scope, kbs, ttlDays, name: f.name, fetch: io.fetch, log: io.err,
          open: f["no-browser"] ? async () => false : io.open,
        };
        const issued = device ? await loginWithDevice(opts) : await loginWithBrowser(opts);
        save({ server, apiKey: issued.key, username: issued.user.username, keyName: issued.info.name, scope: issued.info.scope, savedAt: new Date().toISOString() }, io.env);
        if (f.json) json({ server, user: issued.user, key: { ...issued.info } });
        else io.out(`Signed in to ${server} as ${issued.user.username} (${issued.info.scope} key "${issued.info.name}").`);
        return 0;
      }

      case "logout": {
        const saved = load(io.env);
        if (!saved) return io.out("Not signed in."), 0;
        let revoked = true;
        await new ChipmunkClient({ server: saved.server, apiKey: saved.apiKey, fetch: io.fetch }).revokeSelf().catch(() => (revoked = false));
        clear(io.env);
        if (f.json) json({ ok: true, revoked });
        else io.out(revoked ? "Signed out; the key is revoked." : "Forgot the key locally; the server could not be reached to revoke it — revoke it on the web page.");
        return 0;
      }

      case "whoami": {
        const c = client();
        const me = await c.me();
        if (f.json) json({ server: c.server, ...me });
        else io.out(`${me.user.username} (${me.user.role}) on ${c.server} — ${me.scope ?? "session"} key`);
        return 0;
      }

      case "kb": {
        if (rest[0] !== "list") throw new Exit(2, "Usage: chipmunk kb list");
        const kbs = await client().listKbs();
        if (f.json) return json({ kbs }), 0;
        if (!kbs.length) return io.out("No knowledge bases you can read yet."), 0;
        for (const k of kbs) io.out(`${k.slug.padEnd(20)} ${k.name}  (${k.docCount} docs, ${k.access})`);
        return 0;
      }

      case "docs": {
        if (!rest[0]) throw new Exit(2, "Usage: chipmunk docs <kb>");
        const docs = await client().listDocs(rest[0]);
        if (f.json) return json({ docs }), 0;
        for (const d of docs) io.out(`${d.id}  ${d.title}`);
        return 0;
      }

      case "search": {
        const q = rest.join(" ").trim();
        if (!q) throw new Exit(2, "Usage: chipmunk search <query> [--kb SLUG]");
        const hits = await client().search(q, { kb: f.kb, limit: f.limit ? Number(f.limit) : undefined });
        if (f.json) return json({ query: q, hits }), 0;
        if (!hits.length) return io.out("No matches."), 0;
        hits.forEach((h, i) => io.out(`${i + 1}. ${h.title}  [${h.kbSlug}] ${h.docId}\n   ${h.snippet.replace(/\s+/g, " ")}`));
        return 0;
      }

      case "get": {
        if (!rest[0]) throw new Exit(2, "Usage: chipmunk get <doc-id>");
        const doc = await client().getDoc(rest[0]);
        if (f.json) return json({ doc }), 0;
        io.out(`# ${doc.title}\n[${doc.kbSlug}] ${doc.id} · updated ${doc.updatedAt}\n\n${doc.content}`);
        return 0;
      }

      case "add": {
        const src = rest[0];
        if ((!src && !f.url) || (src && f.url) || !f.kb) throw new Exit(2, "Usage: chipmunk add <file|-> --kb SLUG [--title T]  or  chipmunk add --url URL --kb SLUG");
        const c = client();
        let r: ImportResult;
        if (f.url) r = await c.importUrl(f.kb, f.url, { title: f.title });
        else if (src === "-") r = { doc: await c.addDoc(f.kb, { content: await io.readStdin(), title: f.title }), images: [], duplicate: false };
        else r = await c.importFile(f.kb, new Blob([readFileSync(src!)]), basename(src!), { title: f.title });
        if (f.json) return json(r), 0;
        if (r.duplicate) io.out(`Already in ${f.kb}: "${r.doc.title}" (${r.doc.id}); nothing added.`);
        else io.out(`Added "${r.doc.title}" (${r.doc.id}) to ${f.kb}${r.images.length ? `, with ${r.images.length} image(s)` : ""}.`);
        return 0;
      }

      case "skill": {
        if (rest[0] === "show") return io.out(SKILL_MD), 0;
        if (rest[0] !== "install") throw new Exit(2, "Usage: chipmunk skill install [--agent claude|codex|agents|all] [--dir PATH]");
        let targets: string[];
        if (f.dir) targets = [f.dir];
        else {
          const agent = f.agent ?? "all";
          const names = agent === "all" ? detectedAgents() : [agent];
          for (const n of names) if (!AGENT_DIRS[n]) throw new Exit(2, `Unknown agent "${n}"; use claude, codex, agents or all`);
          if (!names.length) throw new Exit(1, "Found no agent folders (~/.claude, ~/.codex, ~/.agents); pass --agent or --dir");
          targets = names.map((n) => AGENT_DIRS[n]!);
        }
        const files = installSkill(targets);
        if (f.json) json({ installed: files });
        else for (const file of files) io.out(`Installed ${file}`);
        return 0;
      }

      default:
        throw new Exit(2, `Unknown command "${cmd}"\n\n${HELP}`);
    }
  } catch (e) {
    if (e instanceof Exit) {
      io.err(e.message);
      return e.code;
    }
    if (e instanceof ChipmunkError) {
      io.err(`${e.message}${e.status === 401 ? "\nThe key may be revoked; run chipmunk login again." : ""}`);
      return e.status === 401 ? 3 : 1;
    }
    io.err((e as Error).message ?? String(e));
    return 1;
  }
}
