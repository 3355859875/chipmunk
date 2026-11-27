// Maintenance commands, run beside the server:
//   bun src/admin.ts backup [DIR]        copy the database into DIR (default: <data>/backups), stored files into DIR/files
//   bun src/admin.ts restore FILE [--force]
// Both read CHIPMUNK_DATA_DIR like the server does.
import { join } from "node:path";
import { loadConfig } from "./config";
import { backup, restore } from "./lib/backup";

const [cmd, arg, ...rest] = process.argv.slice(2);
const config = loadConfig();

try {
  if (cmd === "backup") {
    const { file, bytes, filesCopied } = backup(config.dataDir, arg ?? join(config.dataDir, "backups"));
    console.log(`Backed up to ${file} (${(bytes / 1024).toFixed(0)} KB), ${filesCopied} new stored file(s) copied beside it`);
  } else if (cmd === "restore" && arg) {
    const { kept } = restore(config.dataDir, arg, { force: rest.includes("--force") });
    console.log(`Restored ${arg}.${kept ? ` The previous database is kept at ${kept}.` : ""} Start the server again.`);
  } else {
    console.log("Usage: admin.ts backup [DIR] | restore FILE [--force]");
    process.exit(cmd ? 2 : 0);
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}
