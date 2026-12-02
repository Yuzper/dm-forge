"""SQLite storage. One connection per request; WAL so the player and DM
processes can share the file."""
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Iterator

from . import config

SCHEMA = """
CREATE TABLE IF NOT EXISTS state (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- One row per DM Forge player. player_id is DM Forge's players.id, which is
-- the identity: usernames can be renamed from DM Forge, ids can't.
CREATE TABLE IF NOT EXISTS accounts (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  player_id           INTEGER NOT NULL UNIQUE,
  username            TEXT    NOT NULL,
  username_key        TEXT    NOT NULL UNIQUE,   -- lowercased; '~off~<id>' while disabled
  display_name        TEXT    NOT NULL DEFAULT '',
  pw_hash             TEXT    NOT NULL,
  password_set_by     TEXT    NOT NULL DEFAULT 'dm' CHECK (password_set_by IN ('dm', 'player')),
  password_changed_at TEXT    NOT NULL,
  disabled            INTEGER NOT NULL DEFAULT 0,
  created_at          TEXT    NOT NULL,
  last_login_at       TEXT
);

-- Only a hash of the cookie value is stored, so a copy of the database (a
-- backup, say) can't be used to sign in as anyone.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash   TEXT PRIMARY KEY,
  account_id   INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at   TEXT NOT NULL,
  expires_at   TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_account ON sessions(account_id);

-- Each player's projected bundle, exactly as DM Forge built it. The server
-- never looks inside: deciding what a player may see happened in DM Forge.
CREATE TABLE IF NOT EXISTS bundles (
  account_id   INTEGER PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  json         TEXT    NOT NULL,
  format       INTEGER NOT NULL,
  published_at TEXT    NOT NULL
);

-- Which images each player's bundle references. /images/<name> is served
-- only to a player whose bundle lists it.
CREATE TABLE IF NOT EXISTS bundle_images (
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name       TEXT    NOT NULL,
  PRIMARY KEY (account_id, name)
);

CREATE TABLE IF NOT EXISTS images (
  name       TEXT PRIMARY KEY,
  sha256     TEXT    NOT NULL,
  size       INTEGER NOT NULL,
  updated_at TEXT    NOT NULL
);

-- Each player's own notes (TipTap JSON, sanitised by app/notes.py). The player
-- is the only writer; `version` catches two devices saving over each other.
-- Kept when an account is disabled, so a re-added player gets them back.
CREATE TABLE IF NOT EXISTS notes (
  account_id INTEGER PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  json       TEXT    NOT NULL,
  version    INTEGER NOT NULL,
  updated_at TEXT    NOT NULL
);

-- Each player's character build (ids and choices; shared/rules/types.ts Build).
-- Rules are checked by the same engine in the player app and in DM Forge; the
-- server only stores it. Every saved version is kept, so the DM can see what
-- changed between two sessions.
CREATE TABLE IF NOT EXISTS builds (
  account_id INTEGER PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  json       TEXT    NOT NULL,
  version    INTEGER NOT NULL,
  updated_at TEXT    NOT NULL
);
-- The DM's comments on a build ("check your fighting style"). The DM only
-- comments; the player changes the build (docs/player-portal-plan.md §8).
CREATE TABLE IF NOT EXISTS build_comments (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id    INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  build_version INTEGER NOT NULL,
  text          TEXT    NOT NULL,
  created_at    TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_build_comments_account ON build_comments(account_id);

CREATE TABLE IF NOT EXISTS build_history (
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  version    INTEGER NOT NULL,
  json       TEXT    NOT NULL,
  saved_at   TEXT    NOT NULL,
  PRIMARY KEY (account_id, version)
);
"""


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def connect() -> sqlite3.Connection:
    # FastAPI opens a request's connection (get_db) on one worker thread and may
    # run the endpoint, and close it, on another. Each connection still serves
    # one request at a time, so sharing it across threads is safe; without this
    # flag sqlite3 refuses and the request fails with a 500 at random.
    conn = sqlite3.connect(config.DB_PATH, timeout=10, isolation_level=None, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 10000")
    return conn


def init() -> None:
    config.DATA_DIR.mkdir(parents=True, exist_ok=True)
    config.IMAGES_DIR.mkdir(parents=True, exist_ok=True)
    conn = connect()
    try:
        conn.execute("PRAGMA journal_mode = WAL")
        conn.executescript(SCHEMA)
    finally:
        conn.close()


@contextmanager
def tx(conn: sqlite3.Connection) -> Iterator[sqlite3.Connection]:
    """An explicit write transaction (the connection runs in autocommit)."""
    conn.execute("BEGIN IMMEDIATE")
    try:
        yield conn
    except BaseException:
        conn.execute("ROLLBACK")
        raise
    else:
        conn.execute("COMMIT")


def get_db() -> Iterator[sqlite3.Connection]:
    """FastAPI dependency."""
    conn = connect()
    try:
        yield conn
    finally:
        conn.close()


def get_state(conn: sqlite3.Connection, key: str) -> str | None:
    row = conn.execute("SELECT value FROM state WHERE key = ?", (key,)).fetchone()
    return row["value"] if row else None


def set_state(conn: sqlite3.Connection, key: str, value: str) -> None:
    conn.execute(
        "INSERT INTO state (key, value) VALUES (?, ?) "
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        (key, value),
    )
