import { Database } from "bun:sqlite";
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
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
 * Copies stored files (content-addressed, never changed) from one files/
 * tree to another, skipping those already there. Returns how many it copied.
 */
function syncFiles(from: string, to: string): number {
  if (!existsSync(from)) return 0;
  let copied = 0;
  for (const shard of readdirSync(from)) {
    if (!/^[0-9a-f]{2}$/.test(shard)) continue;
    for (const name of readdirSync(join(from, shard))) {
      if (!/^[0-9a-f]{64}$/.test(name) || existsSync(join(to, shard, name))) continue;
      mkdirSync(join(to, shard), { recursive: true });
      copyFileSync(join(from, shard, name), join(to, shard, name));
      copied++;
    }
  }
  return copied;
}

/**
 * A consistent copy of the database, safe while the server runs
 * (VACUUM INTO reads one snapshot), plus the stored files. Files go to
 * <dest>/files and are shared by every backup in that folder: each is copied
 * once, since a stored file never changes. Files are copied after the
 * database, so every file the copy points at is there. Returns the new file.
 */
export function backup(dataDir: string, destDir: string): { file: string; bytes: number; filesCopied: number } {
  const src = join(dataDir, DB_FILE);
  if (!existsSync(src)) throw new Error(`No database at ${src}`);
  mkdirSync(destDir, { recursive: true });
  // Two backups in the same second get -2, -3 … rather than failing.
  const base = resolve(destDir, `chipmunk-${stamp()}`);
  let file = `${base}.db`;
  for (let n = 2; existsSync(file); n++) file = `${base}-${n}.db`;
  const db = new Database(src);
  try {
    db.query("VACUUM INTO ?").run(file);
  } finally {
    db.close();
  }
  if (!integrityOk(file)) throw new Error(`The backup at ${file} failed its integrity check`);
  const filesCopied = syncFiles(join(dataDir, "files"), join(destDir, "files"));
  return { file, bytes: statSync(file).size, filesCopied };
}

/**
 * Puts a backup in place of the database, and brings back stored files from
 * the files/ folder beside it. The server must be stopped; a live
 * write-ahead log means it probably is not, so that needs `force`.
 * The current database is kept beside it first.
 */
export function restore(dataDir: string, from: string, opts: { force?: boolean } = {}): { kept: string | null; filesCopied: number } {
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
  const filesCopied = syncFiles(join(dirname(resolve(from)), "files"), join(dataDir, "files"));
  // An older backup is brought up to the current schema now, not on first request.
  const db = new Database(target);
  try {
    migrate(db);
  } finally {
    db.close();
  }
  return { kept, filesCopied };
}
