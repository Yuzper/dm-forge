"""The DM API. Runs as its own process on a port that is only reachable over
the tailnet (`tailscale serve`, never Funnel), and every route also needs the
DM token. DM Forge is its only client.

DM Forge stays the one place that decides what each player may see: it sends
already-projected bundles, and this API stores them without looking inside.
"""
import base64
import binascii
import hashlib
import hmac
import json
import os
import re
import secrets
import shutil
import sqlite3
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from . import auth, config, db

if len(config.DM_TOKEN) < 24:
    # Fail closed: without a real token this process would accept anyone on
    # the tailnet as the DM.
    raise RuntimeError("PORTAL_DM_TOKEN is missing or shorter than 24 characters. Set it in .env.")

IMAGE_NAME = re.compile(r"^[^/\\\x00-\x1f.][^/\\\x00-\x1f]{0,199}$")  # a bare file name: no paths, no dotfiles
SHA256 = re.compile(r"^[0-9a-f]{64}$")
SITE_PATH = re.compile(r"^[A-Za-z0-9_\-][A-Za-z0-9._\-]*(/[A-Za-z0-9_\-][A-Za-z0-9._\-]*)*$")
MAX_SITE_BYTES = 50 * 1024 * 1024


@asynccontextmanager
async def _lifespan(_app: FastAPI):
    db.init()
    yield


app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, lifespan=_lifespan)


def require_dm(request: Request) -> None:
    supplied = request.headers.get("authorization", "")
    if not hmac.compare_digest(supplied.encode(), f"Bearer {config.DM_TOKEN}".encode()):
        raise HTTPException(status_code=401, detail="Wrong or missing DM token.")


def _err(message: str, status: int, **extra) -> JSONResponse:
    return JSONResponse({"error": message, **extra}, status_code=status)


def _status(conn: sqlite3.Connection) -> dict:
    rows = conn.execute(
        "SELECT a.player_id, a.username, a.display_name, a.password_set_by, a.password_changed_at, "
        "a.last_login_at, a.disabled, (b.account_id IS NOT NULL) AS has_bundle "
        "FROM accounts a LEFT JOIN bundles b ON b.account_id = a.id ORDER BY a.username"
    ).fetchall()
    uuid = db.get_state(conn, "campaign_uuid")
    return {
        "campaign": {"uuid": uuid, "name": db.get_state(conn, "campaign_name")} if uuid else None,
        "public_url": config.PUBLIC_URL,
        "published_at": db.get_state(conn, "published_at"),
        "accounts": [
            {
                "player_id": r["player_id"],
                "username": r["username"],
                "display_name": r["display_name"],
                "password_set_by": r["password_set_by"],
                "password_changed_at": r["password_changed_at"],
                "last_login_at": r["last_login_at"],
                "disabled": bool(r["disabled"]),
                "has_bundle": bool(r["has_bundle"]),
            }
            for r in rows
        ],
    }


def _check_campaign(conn: sqlite3.Connection, uuid: str, name: str | None = None) -> JSONResponse | None:
    """One portal serves one campaign. The first roster sync claims it; a push
    from any other campaign is refused rather than mixed in."""
    current = db.get_state(conn, "campaign_uuid")
    if current is None:
        if name is None:
            return _err("Sync the players first.", 409)
        db.set_state(conn, "campaign_uuid", uuid)
    elif current != uuid:
        owner = db.get_state(conn, "campaign_name") or "another campaign"
        return _err(f"This portal belongs to {owner}. It can only serve one campaign.", 409)
    if name is not None:
        db.set_state(conn, "campaign_name", name)
    return None


@app.get("/dm/status", dependencies=[Depends(require_dm)])
def status(conn: sqlite3.Connection = Depends(db.get_db)):
    return _status(conn)


# ── Roster ────────────────────────────────────────────────────────────────────

class CampaignRef(BaseModel):
    uuid: str
    name: str


class RosterPlayer(BaseModel):
    player_id: int
    username: str
    display_name: str = ""
    # Only used when the account is created. DM Forge sends it only for players
    # the server doesn't have yet, and an existing account ignores it, so a sync
    # can never undo a password the player chose.
    password: str | None = None


class RosterBody(BaseModel):
    campaign: CampaignRef
    players: list[RosterPlayer]


@app.put("/dm/players", dependencies=[Depends(require_dm)])
def sync_players(body: RosterBody, conn: sqlite3.Connection = Depends(db.get_db)):
    seen: dict[str, int] = {}
    for p in body.players:
        key = p.username.strip().lower()
        if not key:
            return _err(f"Player {p.player_id} has no username.", 400)
        if key.startswith("~"):
            return _err(f'Usernames can\'t start with "~" ({p.username}).', 400)
        if key in seen and seen[key] != p.player_id:
            return _err(f'Two players share the username "{p.username}".', 400)
        seen[key] = p.player_id

    results = []
    with db.tx(conn):
        refused = _check_campaign(conn, body.campaign.uuid, body.campaign.name)
        if refused:
            return refused
        existing = {r["player_id"]: r for r in conn.execute("SELECT * FROM accounts").fetchall()}
        wanted = {p.player_id for p in body.players}
        t = db.now()

        # Players removed in DM Forge: disable, sign out, drop what they could
        # see. The row stays so a re-added player keeps their password; the
        # username is released so someone else can take it.
        for pid, r in existing.items():
            if pid not in wanted and not r["disabled"]:
                conn.execute("UPDATE accounts SET disabled = 1, username_key = ? WHERE id = ?",
                             (f"~off~{r['id']}", r["id"]))
                auth.delete_sessions_for(conn, r["id"])
                conn.execute("DELETE FROM bundles WHERE account_id = ?", (r["id"],))
                conn.execute("DELETE FROM bundle_images WHERE account_id = ?", (r["id"],))
                results.append({"player_id": pid, "result": "disabled"})

        # Free every key that is about to change first, so two players swapping
        # usernames in one sync doesn't trip the uniqueness constraint.
        for p in body.players:
            r = existing.get(p.player_id)
            if r is not None and r["username_key"] != p.username.strip().lower():
                conn.execute("UPDATE accounts SET username_key = ? WHERE id = ?", (f"~tmp~{r['id']}", r["id"]))

        for p in body.players:
            username = p.username.strip()
            key = username.lower()
            r = existing.get(p.player_id)
            if r is not None:
                conn.execute(
                    "UPDATE accounts SET username = ?, username_key = ?, display_name = ?, disabled = 0 WHERE id = ?",
                    (username, key, p.display_name, r["id"]),
                )
                change = "renamed" if r["username"] != username else ("enabled" if r["disabled"] else "unchanged")
                results.append({"player_id": p.player_id, "result": change})
                continue
            if not p.password:
                results.append({"player_id": p.player_id, "result": "skipped",
                                "error": "No password set in DM Forge, so no account was created."})
                continue
            if len(p.password) > config.MAX_PASSWORD:
                results.append({"player_id": p.player_id, "result": "skipped", "error": "Password is too long."})
                continue
            conn.execute(
                "INSERT INTO accounts (player_id, username, username_key, display_name, pw_hash, "
                "password_set_by, password_changed_at, created_at) VALUES (?, ?, ?, ?, ?, 'dm', ?, ?)",
                (p.player_id, username, key, p.display_name, auth.hash_password(p.password), t, t),
            )
            results.append({"player_id": p.player_id, "result": "created"})

    return {"results": results, **_status(conn)}


class PasswordBody(BaseModel):
    password: str


@app.post("/dm/players/{player_id}/password", dependencies=[Depends(require_dm)])
def reset_password(player_id: int, body: PasswordBody, conn: sqlite3.Connection = Depends(db.get_db)):
    if not body.password or len(body.password) > config.MAX_PASSWORD:
        return _err("Set a password in DM Forge first.", 400)
    with db.tx(conn):
        r = conn.execute("SELECT id FROM accounts WHERE player_id = ? AND disabled = 0", (player_id,)).fetchone()
        if r is None:
            return _err("That player has no account yet. Push to the portal first.", 404)
        conn.execute(
            "UPDATE accounts SET pw_hash = ?, password_set_by = 'dm', password_changed_at = ? WHERE id = ?",
            (auth.hash_password(body.password), db.now(), r["id"]),
        )
        auth.delete_sessions_for(conn, r["id"])  # signed out everywhere
    return _status(conn)


# ── Player notes (read-only for the DM) ───────────────────────────────────────

@app.get("/dm/notes", dependencies=[Depends(require_dm)])
def all_notes(conn: sqlite3.Connection = Depends(db.get_db)):
    rows = conn.execute(
        "SELECT a.player_id, n.json, n.version, n.updated_at FROM notes n "
        "JOIN accounts a ON a.id = n.account_id WHERE a.disabled = 0"
    ).fetchall()
    return {"notes": [
        {"player_id": r["player_id"], "doc": json.loads(r["json"]), "version": r["version"], "updated_at": r["updated_at"]}
        for r in rows
    ]}


# ── Player builds (read-only for the DM: comment only, docs/player-portal-plan.md §8) ──

def _comments_for(conn: sqlite3.Connection, account_id: int) -> list[dict]:
    return [dict(r) for r in conn.execute(
        "SELECT id, build_version, text, created_at FROM build_comments WHERE account_id = ? ORDER BY id",
        (account_id,))]


@app.get("/dm/builds", dependencies=[Depends(require_dm)])
def all_builds(conn: sqlite3.Connection = Depends(db.get_db)):
    rows = conn.execute(
        "SELECT a.id AS account_id, a.player_id, b.json, b.version, b.updated_at FROM builds b "
        "JOIN accounts a ON a.id = b.account_id WHERE a.disabled = 0"
    ).fetchall()
    return {"builds": [
        {"player_id": r["player_id"], "build": json.loads(r["json"]), "version": r["version"],
         "updated_at": r["updated_at"], "comments": _comments_for(conn, r["account_id"])}
        for r in rows
    ]}


class CommentBody(BaseModel):
    text: str


def _build_account(conn: sqlite3.Connection, player_id: int):
    return conn.execute(
        "SELECT a.id, b.version FROM accounts a JOIN builds b ON b.account_id = a.id "
        "WHERE a.player_id = ? AND a.disabled = 0", (player_id,)).fetchone()


@app.post("/dm/builds/{player_id}/comments", dependencies=[Depends(require_dm)])
def add_comment(player_id: int, body: CommentBody, conn: sqlite3.Connection = Depends(db.get_db)):
    text = body.text.strip()
    if not text or len(text) > 2000:
        return _err("A comment needs 1–2000 characters.", 400)
    with db.tx(conn):
        acc = _build_account(conn, player_id)
        if acc is None:
            return _err("That player hasn't saved a build yet.", 404)
        conn.execute("INSERT INTO build_comments (account_id, build_version, text, created_at) VALUES (?, ?, ?, ?)",
                     (acc["id"], acc["version"], text, db.now()))
    return {"comments": _comments_for(conn, acc["id"])}


@app.delete("/dm/builds/{player_id}/comments/{comment_id}", dependencies=[Depends(require_dm)])
def delete_comment(player_id: int, comment_id: int, conn: sqlite3.Connection = Depends(db.get_db)):
    with db.tx(conn):
        acc = _build_account(conn, player_id)
        if acc is None:
            return _err("That player hasn't saved a build yet.", 404)
        conn.execute("DELETE FROM build_comments WHERE id = ? AND account_id = ?", (comment_id, acc["id"]))
    return {"comments": _comments_for(conn, acc["id"])}


# ── Images ────────────────────────────────────────────────────────────────────

@app.get("/dm/images", dependencies=[Depends(require_dm)])
def list_images(conn: sqlite3.Connection = Depends(db.get_db)):
    return {"images": {r["name"]: r["sha256"] for r in conn.execute("SELECT name, sha256 FROM images")}}


@app.put("/dm/images/{name}", dependencies=[Depends(require_dm)])
async def put_image(name: str, sha256: str, request: Request):
    if not IMAGE_NAME.match(name) or not SHA256.match(sha256):
        return _err("Bad image name or checksum.", 400)
    config.IMAGES_DIR.mkdir(parents=True, exist_ok=True)
    tmp = config.IMAGES_DIR / f".upload-{secrets.token_hex(8)}"
    digest = hashlib.sha256()
    size = 0
    try:
        with open(tmp, "wb") as f:
            async for chunk in request.stream():
                size += len(chunk)
                if size > config.MAX_IMAGE_BYTES:
                    return _err(f"{name} is larger than {config.MAX_IMAGE_BYTES // (1024 * 1024)} MB.", 413)
                digest.update(chunk)
                f.write(chunk)
        if digest.hexdigest() != sha256:
            return _err(f"{name} arrived damaged (checksum mismatch). Push again.", 400)
        os.replace(tmp, config.IMAGES_DIR / name)
    finally:
        tmp.unlink(missing_ok=True)

    conn = db.connect()
    try:
        conn.execute(
            "INSERT INTO images (name, sha256, size, updated_at) VALUES (?, ?, ?, ?) "
            "ON CONFLICT(name) DO UPDATE SET sha256 = excluded.sha256, size = excluded.size, "
            "updated_at = excluded.updated_at",
            (name, sha256, size, db.now()),
        )
    finally:
        conn.close()
    return {"name": name, "size": size}


# ── The player web app ────────────────────────────────────────────────────────

class SiteBody(BaseModel):
    files: dict[str, str]  # relative path -> base64


@app.put("/dm/site", dependencies=[Depends(require_dm)])
def put_site(body: SiteBody):
    """Replace the whole player web app at once. DM Forge sends the viewer build
    it ships with, so the app and the bundle format always match."""
    if "index.html" not in body.files:
        return _err("The upload has no index.html.", 400)
    decoded: dict[str, bytes] = {}
    total = 0
    for rel, b64 in body.files.items():
        if not SITE_PATH.match(rel) or ".." in rel.split("/"):
            return _err(f"Refused file path: {rel}", 400)
        try:
            data = base64.b64decode(b64, validate=True)
        except (binascii.Error, ValueError):
            return _err(f"{rel} is not valid base64.", 400)
        total += len(data)
        if total > MAX_SITE_BYTES:
            return _err("The web app upload is too large.", 413)
        decoded[rel] = data

    parent = config.SITE_DIR.parent
    staging = parent / f".site-new-{secrets.token_hex(6)}"
    old = parent / f".site-old-{secrets.token_hex(6)}"
    try:
        for rel, data in decoded.items():
            target = staging / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
        # Two renames: the only moment with no site at all is between them.
        if config.SITE_DIR.exists():
            os.replace(config.SITE_DIR, old)
        os.replace(staging, config.SITE_DIR)
    finally:
        shutil.rmtree(staging, ignore_errors=True)
        shutil.rmtree(old, ignore_errors=True)
    return {"files": len(decoded), "bytes": total}


# ── Bundles ───────────────────────────────────────────────────────────────────

class BundleEntry(BaseModel):
    player_id: int
    bundle: dict
    images: list[str]


class BundlesBody(BaseModel):
    campaign_uuid: str
    format: int
    bundles: list[BundleEntry]


@app.put("/dm/bundles", dependencies=[Depends(require_dm)])
def put_bundles(body: BundlesBody, conn: sqlite3.Connection = Depends(db.get_db)):
    """Replace every player's bundle in one transaction. A player left out of
    the upload is left with nothing — the same rule as the static export, where
    a bundle that isn't republished is deleted."""
    known = {r["name"] for r in conn.execute("SELECT name FROM images")}
    missing = sorted({n for e in body.bundles for n in e.images if n not in known})
    if missing:
        return _err("Some images haven't been uploaded.", 409, missing=missing)

    with db.tx(conn):
        refused = _check_campaign(conn, body.campaign_uuid)
        if refused:
            return refused
        accounts = {
            r["player_id"]: r["id"]
            for r in conn.execute("SELECT id, player_id FROM accounts WHERE disabled = 0")
        }
        conn.execute("DELETE FROM bundle_images")
        conn.execute("DELETE FROM bundles")
        t = db.now()
        stored, no_account = 0, []
        for e in body.bundles:
            account_id = accounts.get(e.player_id)
            if account_id is None:
                no_account.append(e.player_id)
                continue
            conn.execute(
                "INSERT INTO bundles (account_id, json, format, published_at) VALUES (?, ?, ?, ?)",
                (account_id, json.dumps(e.bundle, separators=(",", ":"), ensure_ascii=False), body.format, t),
            )
            conn.executemany(
                "INSERT OR IGNORE INTO bundle_images (account_id, name) VALUES (?, ?)",
                [(account_id, n) for n in e.images],
            )
            stored += 1
        db.set_state(conn, "published_at", t)

        unused = [r["name"] for r in conn.execute(
            "SELECT name FROM images WHERE name NOT IN (SELECT DISTINCT name FROM bundle_images)")]
        conn.executemany("DELETE FROM images WHERE name = ?", [(n,) for n in unused])

    # Files go after the commit: a failed transaction must not have deleted
    # images the old bundles still point at.
    for n in unused:
        (config.IMAGES_DIR / n).unlink(missing_ok=True)

    return {"stored": stored, "no_account": no_account, "images_removed": len(unused), **_status(conn)}
