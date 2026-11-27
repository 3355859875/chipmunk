import { Database } from "bun:sqlite";
import { copyFileSync, existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { migrate } from "../db";

export const DB_FILE = "chipmunk.db";
const stamp = () => new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "").replace("T", "-");

function integrityOk(path: string): boolean {
  const db = new Database(path, { readonly: true });
  try {
    return (db.query("PRAGMA integrity_check").get() as { integrity_check: string }).integrity_check === "ok";
  } finally {
    db.close();
  }
}

/**
 * A consistent copy of the database, safe while the server runs
 * (VACUUM INTO reads one snapshot). Returns the new file.
 */
export function backup(dataDir: string, destDir: string): { file: string; bytes: number } {
  const src = join(dataDir, DB_FILE);
  if (!existsSync(src)) throw new Error(`No database at ${src}`);
  mkdirSync(destDir, { recursive: true });
  const file = resolve(destDir, `chipmunk-${stamp()}.db`);
  const db = new Database(src);
  try {
    db.query("VACUUM INTO ?").run(file);
  } finally {
    db.close();
  }
  if (!integrityOk(file)) throw new Error(`The backup at ${file} failed its integrity check`);
  return { file, bytes: statSync(file).size };
}

/**
 * Puts a backup in place of the database. The server must be stopped; a
 * live write-ahead log means it probably is not, so that needs `force`.
 * The current database is kept beside it first.
 */
export function restore(dataDir: string, from: string, opts: { force?: boolean } = {}): { kept: string | null } {
  if (!existsSync(from)) throw new Error(`No file at ${from}`);
  if (!integrityOk(from)) throw new Error(`${from} is not a healthy SQLite database`);
  const target = join(dataDir, DB_FILE);
  const wal = target + "-wal";
  if (!opts.force && existsSync(wal) && statSync(wal).size > 0) {
    throw new Error("The server seems to be running (its write-ahead log is in use). Stop it first, or pass --force.");
  }
  mkdirSync(dataDir, { recursive: true });
  let kept: string | null = null;
  if (existsSync(target)) {
    kept = `${target}.before-restore-${stamp()}`;
    copyFileSync(target, kept);
  }
  for (const f of [wal, target + "-shm"]) rmSync(f, { force: true });
  copyFileSync(from, target);
  // An older backup is brought up to the current schema now, not on first request.
  const db = new Database(target);
  try {
    migrate(db);
  } finally {
    db.close();
  }
  return { kept };
}
