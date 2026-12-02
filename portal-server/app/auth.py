"""Passwords, sessions and login rate limiting."""
import hashlib
import secrets
import sqlite3
import threading
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

from . import config
from .db import now

_ph = PasswordHasher()  # argon2id with the library's current defaults

# Verified against when the username doesn't exist, so a wrong username takes
# as long to reject as a wrong password and doesn't reveal who has an account.
_DUMMY_HASH = _ph.hash(secrets.token_urlsafe(16))


def hash_password(password: str) -> str:
    return _ph.hash(password)


def verify_password(pw_hash: str | None, password: str) -> bool:
    try:
        return _ph.verify(pw_hash or _DUMMY_HASH, password) and pw_hash is not None
    except (VerificationError, InvalidHashError):
        return False


def needs_rehash(pw_hash: str) -> bool:
    try:
        return _ph.check_needs_rehash(pw_hash)
    except InvalidHashError:
        return False


# ── Sessions ──────────────────────────────────────────────────────────────────

def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _expiry() -> str:
    return (datetime.now(timezone.utc) + timedelta(days=config.SESSION_DAYS)).isoformat(timespec="seconds")


def create_session(conn: sqlite3.Connection, account_id: int) -> str:
    token = secrets.token_urlsafe(32)
    t = now()
    conn.execute(
        "INSERT INTO sessions (token_hash, account_id, created_at, expires_at, last_seen_at) VALUES (?, ?, ?, ?, ?)",
        (_token_hash(token), account_id, t, _expiry(), t),
    )
    return token


def session_account(conn: sqlite3.Connection, token: str | None) -> sqlite3.Row | None:
    """The enabled account behind a session cookie, or None. Slides the expiry
    forward at most once an hour, so a player who visits weekly stays signed in
    without every request writing to the database."""
    if not token:
        return None
    th = _token_hash(token)
    row = conn.execute(
        "SELECT s.token_hash, s.expires_at, s.last_seen_at, a.* FROM sessions s "
        "JOIN accounts a ON a.id = s.account_id WHERE s.token_hash = ?",
        (th,),
    ).fetchone()
    if row is None:
        return None
    t = now()
    if row["expires_at"] <= t or row["disabled"]:
        conn.execute("DELETE FROM sessions WHERE token_hash = ?", (th,))
        return None
    last_seen = datetime.fromisoformat(row["last_seen_at"])
    if datetime.now(timezone.utc) - last_seen > timedelta(hours=1):
        conn.execute(
            "UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE token_hash = ?",
            (t, _expiry(), th),
        )
    return row


def delete_session(conn: sqlite3.Connection, token: str | None) -> None:
    if token:
        conn.execute("DELETE FROM sessions WHERE token_hash = ?", (_token_hash(token),))


def delete_sessions_for(conn: sqlite3.Connection, account_id: int, keep_token: str | None = None) -> None:
    if keep_token:
        conn.execute(
            "DELETE FROM sessions WHERE account_id = ? AND token_hash != ?",
            (account_id, _token_hash(keep_token)),
        )
    else:
        conn.execute("DELETE FROM sessions WHERE account_id = ?", (account_id,))


def purge_expired(conn: sqlite3.Connection) -> None:
    conn.execute("DELETE FROM sessions WHERE expires_at <= ?", (now(),))


# ── Rate limiting ─────────────────────────────────────────────────────────────

class FailureLimiter:
    """Counts failed password attempts per username and per client address in a
    sliding window. In memory on purpose: it only has to slow guessing down, and
    a restart forgetting the count is fine at this scale. Per-username is the
    one that matters — behind Funnel the client address may be the proxy."""

    def __init__(self, window_s: int = 15 * 60, per_user: int = 5, per_ip: int = 30):
        self.window_s = window_s
        self.per_user = per_user
        self.per_ip = per_ip
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def _recent(self, key: str, t: float) -> deque[float]:
        q = self._hits[key]
        while q and q[0] <= t - self.window_s:
            q.popleft()
        return q

    def retry_after(self, username_key: str, ip: str) -> int:
        """Seconds until another attempt is allowed; 0 when it is allowed now."""
        t = time.monotonic()
        with self._lock:
            waits = []
            for key, limit in ((f"u:{username_key}", self.per_user), (f"ip:{ip}", self.per_ip)):
                q = self._recent(key, t)
                if len(q) >= limit:
                    waits.append(int(q[0] + self.window_s - t) + 1)
            return max(waits, default=0)

    def fail(self, username_key: str, ip: str) -> None:
        t = time.monotonic()
        with self._lock:
            self._hits[f"u:{username_key}"].append(t)
            self._hits[f"ip:{ip}"].append(t)

    def clear_user(self, username_key: str) -> None:
        with self._lock:
            self._hits.pop(f"u:{username_key}", None)
