import { Database } from "bun:sqlite";

export type DB = Database;

/**
 * Schema versions, applied in order and recorded in PRAGMA user_version.
 * Never edit a released step; add a new one.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE users (
    id            TEXT PRIMARY KEY,
    username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name  TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL CHECK (role IN ('admin', 'member')),
    created_at    TEXT NOT NULL,
    disabled_at   TEXT
  );

  -- Browser sessions. Only the SHA-256 of the cookie value is stored.
  CREATE TABLE sessions (
    id_hash    TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    user_agent TEXT
  );
  CREATE INDEX sessions_user ON sessions(user_id);

  -- API keys (sk-chipmunk-…). Only the SHA-256 is stored; the key is shown once.
  CREATE TABLE api_keys (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name         TEXT NOT NULL,
    preview      TEXT NOT NULL,
    key_hash     TEXT NOT NULL UNIQUE,
    scope        TEXT NOT NULL CHECK (scope IN ('read', 'write')),
    created_at   TEXT NOT NULL,
    last_used_at TEXT,
    revoked_at   TEXT
  );
  CREATE INDEX api_keys_user ON api_keys(user_id);

  -- One-time codes of the browser (loopback + PKCE) CLI login.
  CREATE TABLE auth_codes (
    code_hash  TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    challenge  TEXT NOT NULL,
    key_name   TEXT NOT NULL,
    scope      TEXT NOT NULL CHECK (scope IN ('read', 'write')),
    expires_at TEXT NOT NULL,
    used_at    TEXT
  );

  -- Device-code CLI login, for machines with no browser.
  CREATE TABLE device_codes (
    device_hash  TEXT PRIMARY KEY,
    user_code    TEXT NOT NULL UNIQUE,
    key_name     TEXT NOT NULL,
    scope        TEXT NOT NULL CHECK (scope IN ('read', 'write')),
    status       TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'denied', 'consumed')),
    user_id      TEXT REFERENCES users(id) ON DELETE CASCADE,
    created_at   TEXT NOT NULL,
    expires_at   TEXT NOT NULL,
    last_poll_at TEXT
  );

  CREATE TABLE knowledge_bases (
    id          TEXT PRIMARY KEY,
    slug        TEXT NOT NULL UNIQUE,
    name        TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    created_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at  TEXT NOT NULL
  );

  -- Who may read or edit a knowledge base. Admins may do both everywhere.
  CREATE TABLE kb_members (
    kb_id   TEXT NOT NULL REFERENCES knowledge_bases(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role    TEXT NOT NULL CHECK (role IN ('reader', 'editor')),
    PRIMARY KEY (kb_id, user_id)
  );
  CREATE INDEX kb_members_user ON kb_members(user_id);

  CREATE TABLE documents (
    seq        INTEGER PRIMARY KEY AUTOINCREMENT,
    id         TEXT NOT NULL UNIQUE,
    kb_id      TEXT NOT NULL REFERENCES knowledge_bases(id) ON DELETE CASCADE,
    title      TEXT NOT NULL,
    filename   TEXT,
    content    TEXT NOT NULL,
    created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX documents_kb ON documents(kb_id);

  -- Full-text index. trigram matches any substring of 3+ characters, so
  -- Chinese works without a word segmenter.
  CREATE VIRTUAL TABLE documents_fts USING fts5(
    title, content, content = 'documents', content_rowid = 'seq', tokenize = 'trigram'
  );
  CREATE TRIGGER documents_ai AFTER INSERT ON documents BEGIN
    INSERT INTO documents_fts(rowid, title, content) VALUES (new.seq, new.title, new.content);
  END;
  CREATE TRIGGER documents_ad AFTER DELETE ON documents BEGIN
    INSERT INTO documents_fts(documents_fts, rowid, title, content) VALUES ('delete', old.seq, old.title, old.content);
  END;
  CREATE TRIGGER documents_au AFTER UPDATE ON documents BEGIN
    INSERT INTO documents_fts(documents_fts, rowid, title, content) VALUES ('delete', old.seq, old.title, old.content);
    INSERT INTO documents_fts(rowid, title, content) VALUES (new.seq, new.title, new.content);
  END;
  `,
  // v2: groups (departments), a third knowledge-base role, grants to groups.
  `
  CREATE TABLE groups (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
    description TEXT NOT NULL DEFAULT '',
    created_at  TEXT NOT NULL
  );

  CREATE TABLE group_members (
    group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (group_id, user_id)
  );
  CREATE INDEX group_members_user ON group_members(user_id);

  -- SQLite cannot change a CHECK in place: rebuild kb_members with 'manager'.
  CREATE TABLE kb_members_v2 (
    kb_id   TEXT NOT NULL REFERENCES knowledge_bases(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role    TEXT NOT NULL CHECK (role IN ('reader', 'editor', 'manager')),
    PRIMARY KEY (kb_id, user_id)
  );
  INSERT INTO kb_members_v2 (kb_id, user_id, role) SELECT kb_id, user_id, role FROM kb_members;
  DROP TABLE kb_members;
  ALTER TABLE kb_members_v2 RENAME TO kb_members;
  CREATE INDEX kb_members_user ON kb_members(user_id);

  CREATE TABLE kb_group_grants (
    kb_id    TEXT NOT NULL REFERENCES knowledge_bases(id) ON DELETE CASCADE,
    group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    role     TEXT NOT NULL CHECK (role IN ('reader', 'editor', 'manager')),
    PRIMARY KEY (kb_id, group_id)
  );
  CREATE INDEX kb_group_grants_group ON kb_group_grants(group_id);

  -- Effective access of a user to a knowledge base: the highest of their own
  -- role and the roles of their groups (1 reader, 2 editor, 3 manager).
  -- Admins are not listed here; they may do everything.
  CREATE VIEW kb_access AS
    SELECT kb_id, user_id, MAX(rank) AS rank FROM (
      SELECT kb_id, user_id, CASE role WHEN 'manager' THEN 3 WHEN 'editor' THEN 2 ELSE 1 END AS rank
      FROM kb_members
      UNION ALL
      SELECT g.kb_id, gm.user_id, CASE g.role WHEN 'manager' THEN 3 WHEN 'editor' THEN 2 ELSE 1 END
      FROM kb_group_grants g JOIN group_members gm ON gm.group_id = g.group_id
    ) GROUP BY kb_id, user_id;
  `,
  // v3: keys may expire and may be limited to some knowledge bases.
  `
  ALTER TABLE api_keys ADD COLUMN expires_at TEXT;
  ALTER TABLE api_keys ADD COLUMN kb_limited INTEGER NOT NULL DEFAULT 0;
  -- For kb_limited keys: the knowledge bases they may reach (still within the user's own access).
  CREATE TABLE api_key_kbs (
    key_id TEXT NOT NULL REFERENCES api_keys(id) ON DELETE CASCADE,
    kb_id  TEXT NOT NULL REFERENCES knowledge_bases(id) ON DELETE CASCADE,
    PRIMARY KEY (key_id, kb_id)
  );
  -- What a CLI login asked for: a JSON array of knowledge-base refs (NULL = all) and a lifetime.
  ALTER TABLE auth_codes ADD COLUMN kb_refs TEXT;
  ALTER TABLE auth_codes ADD COLUMN ttl_days INTEGER;
  ALTER TABLE device_codes ADD COLUMN kb_refs TEXT;
  ALTER TABLE device_codes ADD COLUMN ttl_days INTEGER;
  `,
  // v4: the audit log. No foreign keys: entries outlive the users, keys and
  // knowledge bases they mention. Rows are never changed; old ones are
  // only removed by the retention purge.
  `
  CREATE TABLE audit_log (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    at         TEXT NOT NULL,
    actor_id   TEXT,
    actor_name TEXT,
    via        TEXT NOT NULL CHECK (via IN ('session', 'key', 'anonymous', 'system')),
    key_id     TEXT,
    action     TEXT NOT NULL,
    kb_id      TEXT,
    target     TEXT,
    detail     TEXT,
    ip         TEXT
  );
  CREATE INDEX audit_at ON audit_log(at);
  CREATE INDEX audit_actor ON audit_log(actor_id, id);
  CREATE INDEX audit_action ON audit_log(action, id);
  CREATE INDEX audit_kb ON audit_log(kb_id, id);
  CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_log BEGIN
    SELECT RAISE(ABORT, 'audit_log is append-only');
  END;
  `,
  // v5: imported files. Originals and extracted images are stored once each,
  // by SHA-256, under <data>/files; documents point at them. An image taken
  // out of a document is a document of its own (kind 'image') whose parent
  // is that document, and goes when the parent goes.
  `
  CREATE TABLE files (
    sha256     TEXT PRIMARY KEY,
    size       INTEGER NOT NULL,
    mime       TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  ALTER TABLE documents ADD COLUMN kind TEXT NOT NULL DEFAULT 'note' CHECK (kind IN ('note', 'image'));
  ALTER TABLE documents ADD COLUMN parent_id TEXT REFERENCES documents(id) ON DELETE CASCADE;
  ALTER TABLE documents ADD COLUMN file_sha TEXT REFERENCES files(sha256);
  -- markdown, text, docx, pptx, pdf, html, web, image; NULL for notes written in the app
  ALTER TABLE documents ADD COLUMN source_type TEXT;
  ALTER TABLE documents ADD COLUMN source_url TEXT;
  CREATE INDEX documents_parent ON documents(parent_id);
  CREATE INDEX documents_file ON documents(kb_id, file_sha);
  `,
];

export function openDb(path: string): DB {
  const db = new Database(path, { create: true });
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  migrate(db);
  return db;
}

/** Brings the schema up to `target` (default: the latest). */
export function migrate(db: DB, target = MIGRATIONS.length) {
  const { user_version: current } = db.query("PRAGMA user_version").get() as { user_version: number };
  for (let v = current; v < Math.min(target, MIGRATIONS.length); v++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v]!);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    })();
  }
}
