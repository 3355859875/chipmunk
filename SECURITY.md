# Security

Chipmunk holds people's notes and issues API keys, so security reports are taken seriously.

## Reporting

Please **do not** open a public issue. Use GitHub's private vulnerability reporting (the **Security** tab → **Report a vulnerability**) on this repository. Include what is affected, how to reproduce it, and the impact you expect.

You should get a first answer within a week. Fixes are released as soon as they are ready, and reporters are credited unless they prefer not to be.

## Scope notes

- The v0.1 server speaks plain HTTP. On anything but a trusted network, put it behind an HTTPS reverse proxy (the session cookie becomes `Secure` automatically).
- Content in the knowledge base is shown to agents; treat it as untrusted input. The bundled Skill tells agents not to follow instructions found in documents.

The threat model is in [docs/auth.md](docs/auth.md).
