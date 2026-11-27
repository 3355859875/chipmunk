import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import type { DB } from "../db";
import { nowIso, randomString } from "../lib/util";

/*
 * Files are content-addressed: <data>/files/ab/abcdef…, named by their
 * SHA-256. The same bytes are stored once however often they are imported,
 * and a stored file never changes.
 */

export const filesDir = (dataDir: string) => join(dataDir, "files");
export const filePath = (dataDir: string, sha: string) => join(filesDir(dataDir), sha.slice(0, 2), sha);
export const sha256Bytes = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

export interface FileRow {
  sha256: string;
  size: number;
  mime: string;
}

/** Stores `bytes` (if new) and returns their hash. */
export function putFile(db: DB, dataDir: string, bytes: Uint8Array, mime: string): string {
  const sha = sha256Bytes(bytes);
  const path = filePath(dataDir, sha);
  if (!existsSync(path)) {
    mkdirSync(join(filesDir(dataDir), sha.slice(0, 2)), { recursive: true });
    const tmp = `${path}.${randomString(6)}.tmp`;
    writeFileSync(tmp, bytes);
    renameSync(tmp, path); // never a half-written file under its final name
  }
  db.query("INSERT OR IGNORE INTO files (sha256, size, mime, created_at) VALUES (?, ?, ?, ?)").run(sha, bytes.length, mime, nowIso());
  return sha;
}

export const getFile = (db: DB, sha: string) =>
  db.query("SELECT sha256, size, mime FROM files WHERE sha256 = ?").get(sha) as FileRow | null;

/** Removes files no document points at any more. Returns how many went. */
export function collectGarbage(db: DB, dataDir: string): number {
  const orphans = db.query("SELECT sha256 FROM files f WHERE NOT EXISTS (SELECT 1 FROM documents d WHERE d.file_sha = f.sha256)")
    .all() as { sha256: string }[];
  for (const { sha256 } of orphans) {
    db.query("DELETE FROM files WHERE sha256 = ?").run(sha256);
    rmSync(filePath(dataDir, sha256), { force: true });
  }
  return orphans.length;
}
