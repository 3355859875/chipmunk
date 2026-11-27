# Contributing

Thanks for helping! Issues and pull requests are welcome in English or Chinese (中文也可以).

## Before you start

- **Bugs**: open an issue with the bug template — what you did, what you expected, what happened, and your version (`chipmunk --version`, server log line).
- **Features**: open an issue first so we can agree on the shape before you write code. Larger design changes get an ADR in `docs/decisions/`.
- **Security problems**: do not open a public issue; see [SECURITY.md](SECURITY.md).

## Making a change

```sh
bun install
bun run dev        # server :4517 + web :5173
bun test
bun run typecheck
```

- Keep changes focused; one topic per pull request.
- When API behaviour changes, update `docs/api.md`, `packages/sdk` and the tests in the same pull request.
- Schema changes are new steps appended to `MIGRATIONS` in `apps/server/src/db.ts`; never edit a released one.
- New UI text goes through `t("…")` with a Chinese entry in `apps/web/src/i18n.ts` (a test checks this).
- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/): `feat(server): …`, `fix(web): …`, `docs: …`.

By contributing you agree that your contribution is licensed under the MIT License.
