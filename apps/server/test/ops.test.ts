import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate, openDb } from "../src/db";
import { backup, DB_FILE, restore } from "../src/lib/backup";
import { collectGarbage, filePath, putFile } from "../src/store/files";
import { anonClient, makeServer } from "./helpers";

describe("health", () => {
  test("reports version, database and schema", async () => {
    const { app } = makeServer();
    const r = await anonClient(app)("GET", "/api/health");
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ name: "chipmunk", status: "ok", database: "ok" });
    expect(r.body.schema).toBeGreaterThanOrEqual(4);
  });

  test("503 when the database is gone", async () => {
    const { app, db } = makeServer();
    db.close();
    const r = await anonClient(app)("GET", "/api/health");
    expect(r.status).toBe(503);
    expect(r.body).toMatchObject({ status: "degraded", database: "error" });
  });

  test("every response carries a request id; a sane incoming one is kept", async () => {
    const { app } = makeServer();
    const own = await app.request("http://chipmunk.test/api/health");
    expect(own.headers.get("x-request-id")).toMatch(/^\w{12}$/);
    const kept = await app.request("http://chipmunk.test/api/health", { headers: { "x-request-id": "proxy-123" } });
    expect(kept.headers.get("x-request-id")).toBe("proxy-123");
    const junk = await app.request("http://chipmunk.test/api/health", { headers: { "x-request-id": "<script>" } });
    expect(junk.headers.get("x-request-id")).not.toBe("<script>");
  });
});

describe("backup and restore", () => {
  const fresh = () => {
    const dir = mkdtempSync(join(tmpdir(), "chipmunk-test-"));
    const db = openDb(join(dir, DB_FILE));
    db.exec("INSERT INTO groups (id, name, created_at) VALUES ('g1', 'before', '2026-01-01')");
    return { dir, db };
  };

  const withReferencedFile = () => {
    const { dir, db } = fresh();
    const sha = putFile(db, dir, new TextEncoder().encode("original"), "text/plain");
    db.exec("INSERT INTO knowledge_bases (id, slug, name, created_at) VALUES ('kb', 'kb', 'KB', '2026-01-01')");
    db.query(`INSERT INTO documents (id, kb_id, title, content, created_at, updated_at, file_sha)
      VALUES ('doc', 'kb', 'Doc', 'content', '2026-01-01', '2026-01-01', ?)`).run(sha);
    return { dir, db, sha };
  };

  test("backs up a live database and restores it", () => {
    const { dir, db } = fresh();
    const { file } = backup(dir, join(dir, "backups"));
    db.exec("UPDATE groups SET name = 'after'");
    db.close(); // server stopped

    const { kept } = restore(dir, file);
    expect(kept).toContain("before-restore");
    const back = new Database(join(dir, DB_FILE));
    expect(back.query("SELECT name FROM groups").get()).toEqual({ name: "before" });
    back.close();
  });

  test("stored files go with the backup, once each, and come back on restore", () => {
    const { dir, db } = fresh();
    const sha = putFile(db, dir, new TextEncoder().encode("original"), "text/plain");
    const first = backup(dir, join(dir, "backups"));
    expect(first.filesCopied).toBe(1);
    expect(backup(dir, join(dir, "backups")).filesCopied).toBe(0); // already there
    db.close();
    rmSync(join(dir, "files"), { recursive: true });
    expect(restore(dir, first.file).filesCopied).toBe(1);
    expect(readFileSync(filePath(dir, sha), "utf8")).toBe("original");
  });

  test("a deletion after the SQLite snapshot cannot produce a successful incomplete backup", () => {
    const { dir, db, sha } = withReferencedFile();
    const dest = join(dir, "backups");
    expect(() => backup(dir, dest, { afterSnapshot: () => {
      db.exec("DELETE FROM documents WHERE id = 'doc'");
      collectGarbage(db, dir);
    } })).toThrow(/missing a referenced file/);
    expect(existsSync(filePath(dir, sha))).toBe(false);
    expect(readdirSync(dest).filter((f) => f.endsWith(".db"))).toEqual([]);
    db.close();
  });

  test("refuses corrupted stored files and does not publish a backup", () => {
    const { dir, db, sha } = withReferencedFile();
    writeFileSync(filePath(dir, sha), "tampered");
    const dest = join(dir, "backups");
    expect(() => backup(dir, dest)).toThrow(/corrupted/);
    expect(readdirSync(dest).filter((f) => f.endsWith(".db"))).toEqual([]);
    db.close();
  });

  test("restores referenced files, and rejects a missing or corrupted backup before changing the database", () => {
    const { dir, db, sha } = withReferencedFile();
    const { file } = backup(dir, join(dir, "backups"));
    db.exec("UPDATE groups SET name = 'after'");
    db.close();
    const blob = filePath(join(dir, "backups"), sha);
    rmSync(blob);
    expect(() => restore(dir, file)).toThrow(/missing a referenced file/);
    let current = new Database(join(dir, DB_FILE), { readonly: true });
    expect(current.query("SELECT name FROM groups").get()).toEqual({ name: "after" });
    current.close();
    writeFileSync(blob, "not the original");
    expect(() => restore(dir, file)).toThrow(/corrupted/);
    writeFileSync(blob, "original");
    rmSync(filePath(dir, sha));
    restore(dir, file);
    expect(readFileSync(filePath(dir, sha), "utf8")).toBe("original");
    current = new Database(join(dir, DB_FILE), { readonly: true });
    expect(current.query("SELECT name FROM groups").get()).toEqual({ name: "before" });
    current.close();
  });

  test("refuses a corrupt existing target file rather than keeping it after restore", () => {
    const { dir, db, sha } = withReferencedFile();
    const { file } = backup(dir, join(dir, "backups"));
    db.exec("UPDATE groups SET name = 'after'");
    db.close();
    writeFileSync(filePath(dir, sha), "tampered");
    expect(() => restore(dir, file)).toThrow(/corrupted/);
    const current = new Database(join(dir, DB_FILE), { readonly: true });
    expect(current.query("SELECT name FROM groups").get()).toEqual({ name: "after" });
    current.close();
  });

  test("restores backups from before file storage and upgrades their schema", () => {
    const dir = mkdtempSync(join(tmpdir(), "chipmunk-old-"));
    const db = new Database(join(dir, DB_FILE), { create: true });
    migrate(db, 4);
    const { file } = backup(dir, join(dir, "backups"));
    db.close();
    restore(dir, file);
    const restored = new Database(join(dir, DB_FILE), { readonly: true });
    expect(restored.query("PRAGMA user_version").get()).toEqual({ user_version: 5 });
    restored.close();
  });

  test("refuses to restore under a running server unless forced", () => {
    const { dir, db } = fresh();
    const { file } = backup(dir, join(dir, "backups"));
    db.exec("INSERT INTO groups (id, name, created_at) VALUES ('g2', 'x', '2026-01-01')"); // WAL in use
    expect(() => restore(dir, file)).toThrow(/running/);
    db.close();
  });

  test("refuses a file that is not a database", () => {
    const { dir, db } = fresh();
    db.close();
    const junk = join(dir, "junk.db");
    writeFileSync(junk, "not sqlite at all, not even close".repeat(100));
    expect(() => restore(dir, junk)).toThrow();
  });
});
