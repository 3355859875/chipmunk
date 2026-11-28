<div align="center">

<img src="apps/web/public/chipmunk-forager.svg" width="96" alt="chipmunk">

# Chipmunk

### A self-hosted knowledge base for your company's AI agents.

Admins stash documents in; people browse them on the web as linked notes;
Claude Code, Codex, pi and other agents search and add to them through a CLI and a Skill —
each with its own revocable key.

[简体中文](README.md) · **English**

<img src="docs/images/home.png" width="860" alt="Knowledge bases">

</div>

> **Status: M1, the enterprise foundation, is done.** Accounts, groups and three roles, scoped API keys, the audit log, Docker deployment, the admin console and the OpenAPI document work today.
> **M2, ingestion, is under way:** Word, PowerPoint, PDF, web pages and images can be imported. OCR, an ingestion queue, linking imports to existing knowledge, MCP, semantic search, and email / Feishu / DingTalk notifications are on the [roadmap](docs/roadmap.md).
> **Retrieval direction:** WeMM-Embedding 4B, LanceDB, and traceable agent-assisted chunk refinement. An [experimental model service and retrieval pipeline](docs/wemm.md) are available; production search still uses SQLite and the storage migration is not finished. See [ADR 0009](docs/decisions/0009-multimodal-retrieval.md).

## What it does

**For agents**
- **Sign in like `gh auth login`.** `chipmunk login` opens your browser, you approve, and the CLI gets its own API key (loopback redirect + PKCE, or a device code without a browser).
- **Least-privilege keys.** Read-only or read-write, optionally limited to some knowledge bases and given an expiry, revocable any time. A key never exceeds its owner.
- **OpenAPI.** `/api/openapi.json` is generated from the route code, with a read-only API reference page in the console, for your own scripts and integrations.
- **A Skill.** `chipmunk skill install` puts a `SKILL.md` into Claude Code, Codex and `~/.agents/skills`, telling agents to search before guessing and to cite what they found.

**For the company**
- **Organisation and access.** Admins create accounts and groups (departments). A knowledge base gives readers, editors or managers their role, person by person or a whole group at once. Search, the graph and the API only ever show what you may read.
- **Audit log.** Sign-ins, account and access changes, keys issued and revoked, document edits, and every search and read an agent makes: append-only, filterable, exportable.
- **Admin console.** Built on Ant Design, menu by role, Chinese by default with English, light and dark.

**The knowledge**
- **Import what you already have.** Word (.docx), PowerPoint (.pptx), PDF, web pages (by URL or .html), Markdown, text and images. Text becomes Markdown (headings, lists, tables, a section per slide, page marks for PDFs); every picture in a file becomes an image node of its own, linked from where it stood. Originals are kept once each, by content, and can be downloaded.
- **Linked notes.** Markdown with `[[wikilinks]]`, linked notes and an Obsidian-like graph (image nodes hidden until you ask for them).
- **Search in Chinese and English.** SQLite FTS5 trigram index, no word segmenter needed.

**Running it**
- **One container, one volume.** Docker images for amd64 and arm64, a public Compose file and an install script you can read; online backups, a health check and JSON logs.

<table>
<tr>
<td width="50%"><img src="docs/images/access.png" alt="Members and access"></td>
<td width="50%"><img src="docs/images/audit.png" alt="Audit log"></td>
</tr>
<tr>
<td align="center"><sub>Members and access, by group</sub></td>
<td align="center"><sub>Audit log</sub></td>
</tr>
</table>

## Quick start

With Docker (see [docs/deploy.md](docs/deploy.md), in Chinese):

```sh
curl -fsSL https://raw.githubusercontent.com/3355859875/chipmunk/main/scripts/install.sh | sh
```

The script is in [`scripts/install.sh`](scripts/install.sh): it checks for Docker, writes `docker-compose.yml`, starts the container and prints the setup code.

From source, with [Bun](https://bun.sh) 1.4+:

```sh
git clone <this repository> chipmunk && cd chipmunk
bun install
bun run build      # web app and the chipmunk CLI binary
bun run start      # serves the API and the web app on :4517
```

The first start prints a **setup code**. Open `http://<host>:4517/setup`, enter it and create the admin. Settings are environment variables — see [`.env.example`](.env.example).

### Connect an agent

```sh
packages/cli/dist/chipmunk login --server <host>:4517          # approve in the browser
packages/cli/dist/chipmunk skill install                       # Claude Code, Codex, ~/.agents
chipmunk search "rollback" --json                              # what the agent will run
```

Add `--scope write` to let it add notes, or `--device` on a machine with no browser. See [docs/cli.md](docs/cli.md).

## How it fits together

```
browser ──► apps/web (React) ──same origin──► apps/server (Bun + Hono) ──► SQLite (+ FTS5)
agent ──Skill──► chipmunk CLI ──API key──────┘
```

| Folder | What |
| --- | --- |
| `apps/server` | HTTP API, auth, storage; also serves the built web app |
| `apps/web` | The web app |
| `packages/cli` | `chipmunk`, compiled to a single binary |
| `packages/sdk` | Types and API client shared by all three |
| `skills/chipmunk` | The Agent Skill |
| `docs/` | Architecture, auth, API, CLI, UI, decisions (in Chinese for now) |

## Development

```sh
bun run dev        # server on :4517 with reload, web on :5173
bun test           # server, CLI end-to-end and web tests
bun run typecheck
```

See [docs/development.md](docs/development.md). Issues and pull requests are welcome — please read [CONTRIBUTING.md](CONTRIBUTING.md), and report security problems privately as described in [SECURITY.md](SECURITY.md).

## Acknowledgements

- [magpie](https://github.com/yetone/magpie) — the look of the web app and the idea of an animal hopping on the loading skeleton (MIT; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)).
- [pi](https://github.com/badlogic/pi-mono) — the agent toolkit planned for document ingestion.

## License

[MIT](LICENSE)
