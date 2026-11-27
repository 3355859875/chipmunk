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

> **Status: v0.1 demo.** Accounts, permissions, CLI login, Markdown notes, full-text search and the note graph work.
> File ingestion (PDF, images, video), semantic search and the review queue are on the [roadmap](docs/roadmap.md).

## What it does

- **Knowledge bases with permissions.** Admins create knowledge bases and decide who may read or edit each one. Search, the graph and the API only ever see what you may read.
- **Notes that link.** Markdown with `[[wikilinks]]`, linked-note lists, and an Obsidian-style graph with ghost nodes for notes not yet written.
- **Search that works for Chinese and English.** SQLite FTS5 with a trigram index — no word segmenter needed.
- **Agents sign in like `gh auth login`.** `chipmunk login` opens your browser, you approve, the CLI gets its own API key (loopback redirect + PKCE; a device code on machines without a browser). Keys are read-only or read-write and can be revoked any time.
- **A Skill for your agents.** `chipmunk skill install` puts a `SKILL.md` into Claude Code, Codex and `~/.agents/skills` (pi and others), telling them to search before guessing and to cite what they found.
- **One process, one data folder.** Bun + SQLite; back up by copying the folder.

<table>
<tr>
<td width="50%"><img src="docs/images/graph.png" alt="Note graph"></td>
<td width="50%"><img src="docs/images/loader.png" alt="The chipmunk hopping on the loading skeleton"></td>
</tr>
<tr>
<td align="center"><sub>The note graph</sub></td>
<td align="center"><sub>Slow loads get a chipmunk hopping on the skeleton</sub></td>
</tr>
</table>

## Quick start

Needs [Bun](https://bun.sh) 1.4+.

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
