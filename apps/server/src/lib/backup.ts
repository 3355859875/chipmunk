import { Database } from "bun:sqlite";
import { createHash, randomUUID } from "node:crypto";
import { closeSync, constants, copyFileSync, existsSync, mkdirSync, openSync, readSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { migrate } from "../db";

export const DB_FILE = "chipmunk.db";
const stamp = () => new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "").replace("T", "-");
const tempPath = (path: string) => `${path}.${randomUUID()}.tmp`;

function integrityOk(path: string): boolean {
  const db = new Database(path, { readonly: true });
  try {
    return (db.query("PRAGMA integrity_check").get() as { integrity_check: string }).integrity_check === "ok";
  } finally {
    db.close();
  }
}

interface ReferencedFile { sha: string; size: number | null }

/** Old backups before schema v5 have no file references. */
function referencedFiles(snapshot: string): ReferencedFile[] {
  const db = new Database(snapshot, { readonly: true });
  try {
    const columns = db.query("PRAGMA table_info(documents)").all() as { name: string }[];
    if (!columns.some((col) => col.name === "file_sha")) return [];
    return db.query(`SELECT DISTINCT d.file_sha AS sha, f.size AS size FROM documents d
      LEFT JOIN files f ON f.sha256 = d.file_sha WHERE d.file_sha IS NOT NULL`).all() as ReferencedFile[];
  } finally {
    db.close();
  }
}

function fileMatches(path: string, sha: string, size: number): boolean {
  const hash = createHash("sha256");
  const fd = openSync(path, "r");
  try {
    const buffer = Buffer.alloc(256 * 1024);
    let total = 0;
    for (;;) {
      const n = readSync(fd, buffer, 0, buffer.length, null);
      if (!n) break;
      total += n;
      hash.update(buffer.subarray(0, n));
    }
    return total === size && hash.digest("hex") === sha;
  } finally {
    closeSync(fd);
  }
}

/** Validate all files referenced by the snapshot, not only the SQLite file. */
function verifyFiles(files: ReferencedFile[], dir: string, allowMissing = false): void {
  for (const { sha, size } of files) {
    if (!/^[0-9a-f]{64}$/.test(sha) || !Number.isSafeInteger(size) || size! < 0) throw new Error("Backup database has an invalid file reference");
    const path = join(dir, sha.slice(0, 2), sha);
    if (!existsSync(path)) {
      if (allowMissing) continue;
      throw new Error(`Backup is missing a referenced file: ${sha}`);
    }
    if (!fileMatches(path, sha, size!)) throw new Error(`Stored file is corrupted: ${path}`);
  }
}

/** Copy through a temporary file, so interrupted copies are never mistaken for complete files. */
function syncFiles(from: string, to: string): number {
  if (!existsSync(from)) return 0;
  let copied = 0;
  for (const shard of readdirSync(from)) {
    if (!/^[0-9a-f]{2}$/.test(shard)) continue;
    for (const name of readdirSync(join(from, shard))) {
      if (!/^[0-9a-f]{64}$/.test(name) || existsSync(join(to, shard, name))) continue;
      const dest = join(to, shard, name);
      mkdirSync(dirname(dest), { recursive: true });
      const tmp = tempPath(dest);
      try {
        copyFileSync(join(from, shard, name), tmp, constants.COPYFILE_EXCL);
        if (!existsSync(dest)) { renameSync(tmp, dest); copied++; }
      } finally {
        rmSync(tmp, { force: true });
      }
    }
  }
  return copied;
}

/** Reserve the name across processes before publishing the completed snapshot. */
function publishSnapshot(tmp: string, base: string): string {
  for (let n = 1; ; n++) {
    const file = `${base}${n === 1 ? "" : `-${n}`}.db`;
    const lock = `${file}.lock`;
    let fd: number;
    try { fd = openSync(lock, "wx"); } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "EEXIST") continue;
      throw e;
    }
    closeSync(fd);
    try {
      if (existsSync(file)) continue;
      renameSync(tmp, file);
      return file;
    } finally {
      rmSync(lock, { force: true });
    }
  }
}

/**
 * VACUUM INTO takes a consistent SQLite snapshot. Verify the referenced
 * content-addressed files after copying: a concurrent deletion may otherwise
 * leave a valid database that cannot restore its attachments. Only publish a
 * .db after both checks pass. `afterSnapshot` lets tests simulate that race.
 */
export function backup(dataDir: string, destDir: string, hooks?: { afterSnapshot?: () => void }): { file: string; bytes: number; filesCopied: number } {
  const src = join(dataDir, DB_FILE);
  if (!existsSync(src)) throw new Error(`No database at ${src}`);
  mkdirSync(destDir, { recursive: true });
  const base = resolve(destDir, `chipmunk-${stamp()}`);
  const tmp = tempPath(`${base}.db`);
  try {
    const db = new Database(src);
    try {
      db.query("VACUUM INTO ?").run(tmp);
    } finally {
      db.close();
    }
    if (!integrityOk(tmp)) throw new Error(`The backup at ${tmp} failed its integrity check`);
    const files = referencedFiles(tmp);
    hooks?.afterSnapshot?.();
    const filesCopied = syncFiles(join(dataDir, "files"), join(destDir, "files"));
    verifyFiles(files, join(destDir, "files"));
    const file = publishSnapshot(tmp, base);
    return { file, bytes: statSync(file).size, filesCopied };
  } finally {
    rmSync(tmp, { force: true });
  }
}

/**
 * Verify the entire backup before touching the target database. Prepare and
 * migrate a temporary database, then atomically replace the target, keeping
 * a copy of the old database. The server must be stopped.
 */
export function restore(dataDir: string, from: string, opts: { force?: boolean } = {}): { kept: string | null; filesCopied: number } {
  if (!existsSync(from)) throw new Error(`No file at ${from}`);
  if (!integrityOk(from)) throw new Error(`${from} is not a healthy SQLite database`);
  const files = referencedFiles(from);
  const sourceFiles = join(dirname(resolve(from)), "files");
  verifyFiles(files, sourceFiles);
  const target = join(dataDir, DB_FILE);
  const wal = target + "-wal";
  if (!opts.force && existsSync(wal) && statSync(wal).size > 0) {
    throw new Error("The server seems to be running (its write-ahead log is in use). Stop it first, or pass --force.");
  }
  const targetFiles = join(dataDir, "files");
  verifyFiles(files, targetFiles, true); // Do not silently keep a corrupt existing file.
  mkdirSync(dataDir, { recursive: true });
  const filesCopied = syncFiles(sourceFiles, targetFiles);
  verifyFiles(files, targetFiles);
  const tmp = tempPath(target);
  try {
    copyFileSync(from, tmp, constants.COPYFILE_EXCL);
    const db = new Database(tmp);
    try { migrate(db); } finally { db.close(); }
    if (!integrityOk(tmp)) throw new Error("The restored database failed its integrity check");
    verifyFiles(referencedFiles(tmp), targetFiles);
    let kept: string | null = null;
    if (existsSync(target)) {
      const base = `${target}.before-restore-${stamp()}`;
      kept = base;
      for (let n = 2; existsSync(kept); n++) kept = `${base}-${n}`;
      copyFileSync(target, kept, constants.COPYFILE_EXCL);
    }
    for (const f of [wal, target + "-shm"]) rmSync(f, { force: true });
    renameSync(tmp, target);
    return { kept, filesCopied };
  } finally {
    rmSync(tmp, { force: true });
  }
}
