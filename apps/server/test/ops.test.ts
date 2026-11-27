import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../src/db";
import { backup, DB_FILE, restore } from "../src/lib/backup";
import { filePath, putFile } from "../src/store/files";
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
