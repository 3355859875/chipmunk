#!/usr/bin/env bun
import { run } from "./cli";
import { openBrowser } from "./open";

const code = await run(process.argv.slice(2), {
  out: (s) => console.log(s),
  err: (s) => console.error(s),
  env: process.env,
  open: openBrowser,
  readStdin: () => Bun.stdin.text(),
});
process.exit(code);
