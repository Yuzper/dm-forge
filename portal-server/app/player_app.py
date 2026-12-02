"""The internet-facing app (behind Tailscale Funnel): player login, each
player's own bundle and images, and the player web app itself.

There is no route here that writes anything a player didn't type, and no DM
route at all — those live in dm_app.py, in a different process on a port
Funnel never forwards.
"""
import json
import mimetypes
import re
import sqlite3
from contextlib import asynccontextmanager
from urllib.parse import urlsplit

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from pydantic import BaseModel

from . import auth, config, db, notes


@asynccontextmanager
async def _lifespan(_app: FastAPI):
    db.init()
    conn = db.connect()
    try:
        auth.purge_expired(conn)
    finally:
        conn.close()
    yield


app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, lifespan=_lifespan)
limiter = auth.FailureLimiter()

IMAGE_NAME = re.compile(r"^[^/\\\x00-\x1f.][^/\\\x00-\x1f]{0,199}$")  # a bare file name: no paths, no dotfiles

# React sets styles through the DOM, which CSP allows; 'unsafe-inline' for
# style-src covers the few style attributes the rich-text renderer emits.
# https: images because an article can embed a picture from the web, which the
# static site always showed.
CSP = (
    "default-src 'self'; img-src 'self' data: blob: https:; style-src 'self' 'unsafe-inline'; "
    "script-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; "
    "object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
)


@app.middleware("http")
async def _hardening(request: Request, call_next):
    # The session cookie is SameSite=Strict, which already keeps other sites
    # from making requests as a player. This is the second lock: a state-changing
    # request whose Origin isn't this host is refused outright.
    if request.method not in ("GET", "HEAD", "OPTIONS"):
        origin = request.headers.get("origin")
        if origin and urlsplit(origin).netloc != request.headers.get("host", ""):
            return JSONResponse({"error": "Cross-site request refused."}, status_code=403)
    response = await call_next(request)
    response.headers.setdefault("Content-Security-Policy", CSP)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    response.headers.setdefault("X-Frame-Options", "DENY")
    return response


def _client_ip(request: Request) -> str:
    return request.client.host if request.client else "?"


def _set_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        config.COOKIE_NAME, token,
        max_age=config.SESSION_DAYS * 24 * 3600,
        httponly=True, secure=config.COOKIE_SECURE, samesite="strict", path="/",
    )


def _current(request: Request, conn: sqlite3.Connection) -> sqlite3.Row:
    row = auth.session_account(conn, request.cookies.get(config.COOKIE_NAME))
    if row is None:
        raise HTTPException(status_code=401, detail="Not signed in.")
    return row


# ── API ───────────────────────────────────────────────────────────────────────

class LoginBody(BaseModel):
    username: str
    password: str


@app.post("/api/login")
def login(body: LoginBody, request: Request, conn: sqlite3.Connection = Depends(db.get_db)):
    key = body.username.strip().lower()
    ip = _client_ip(request)
    wait = limiter.retry_after(key, ip)
    if wait:
        return JSONResponse(
            {"error": f"Too many attempts. Try again in {max(1, wait // 60)} minute(s)."},
            status_code=429, headers={"Retry-After": str(wait)},
        )
    if not key or len(body.password) > config.MAX_PASSWORD:
        limiter.fail(key, ip)
        return JSONResponse({"error": "Incorrect username or password."}, status_code=401)

    row = conn.execute(
        "SELECT * FROM accounts WHERE username_key = ? AND disabled = 0", (key,)
    ).fetchone()
    if not auth.verify_password(row["pw_hash"] if row else None, body.password):
        limiter.fail(key, ip)
        return JSONResponse({"error": "Incorrect username or password."}, status_code=401)

    limiter.clear_user(key)
    with db.tx(conn):
        if auth.needs_rehash(row["pw_hash"]):
            conn.execute("UPDATE accounts SET pw_hash = ? WHERE id = ?",
                         (auth.hash_password(body.password), row["id"]))
        conn.execute("UPDATE accounts SET last_login_at = ? WHERE id = ?", (db.now(), row["id"]))
        token = auth.create_session(conn, row["id"])
    response = JSONResponse({"username": row["username"], "display_name": row["display_name"]})
    _set_cookie(response, token)
    return response


@app.post("/api/logout")
def logout(request: Request, conn: sqlite3.Connection = Depends(db.get_db)):
    auth.delete_session(conn, request.cookies.get(config.COOKIE_NAME))
    response = Response(status_code=204)
    response.delete_cookie(config.COOKIE_NAME, path="/", secure=config.COOKIE_SECURE,
                           httponly=True, samesite="strict")
    return response


@app.get("/api/me")
def me(request: Request, conn: sqlite3.Connection = Depends(db.get_db)):
    row = _current(request, conn)
    return {
        "username": row["username"],
        "display_name": row["display_name"],
        "password_set_by": row["password_set_by"],
    }


class PasswordBody(BaseModel):
    current: str
    new: str


@app.post("/api/me/password")
def change_password(body: PasswordBody, request: Request, conn: sqlite3.Connection = Depends(db.get_db)):
    row = _current(request, conn)
    key = row["username_key"]
    ip = _client_ip(request)
    wait = limiter.retry_after(key, ip)
    if wait:
        return JSONResponse({"error": "Too many attempts. Try again later."},
                            status_code=429, headers={"Retry-After": str(wait)})
    if not auth.verify_password(row["pw_hash"], body.current):
        limiter.fail(key, ip)
        return JSONResponse({"error": "Your current password is not right."}, status_code=400)
    if not (config.MIN_PLAYER_PASSWORD <= len(body.new) <= config.MAX_PASSWORD):
        return JSONResponse(
            {"error": f"Use at least {config.MIN_PLAYER_PASSWORD} characters."}, status_code=400)
    token = request.cookies.get(config.COOKIE_NAME)
    with db.tx(conn):
        conn.execute(
            "UPDATE accounts SET pw_hash = ?, password_set_by = 'player', password_changed_at = ? WHERE id = ?",
            (auth.hash_password(body.new), db.now(), row["id"]),
        )
        # Signs out every other device: the usual reason to change a password
        # is that someone else might know it.
        auth.delete_sessions_for(conn, row["id"], keep_token=token)
    return Response(status_code=204)


@app.get("/api/me/bundle")
def my_bundle(request: Request, conn: sqlite3.Connection = Depends(db.get_db)):
    row = _current(request, conn)
    b = conn.execute("SELECT json FROM bundles WHERE account_id = ?", (row["id"],)).fetchone()
    if b is None:
        return JSONResponse({"error": "Your DM hasn't shared anything with you yet."}, status_code=404)
    return Response(b["json"], media_type="application/json",
                    headers={"Cache-Control": "private, no-cache"})


@app.get("/api/me/notes")
def my_notes(request: Request, conn: sqlite3.Connection = Depends(db.get_db)):
    row = _current(request, conn)
    n = conn.execute("SELECT json, version, updated_at FROM notes WHERE account_id = ?", (row["id"],)).fetchone()
    if n is None:
        return {"doc": None, "version": 0, "updated_at": None}
    return {"doc": json.loads(n["json"]), "version": n["version"], "updated_at": n["updated_at"]}


class NotesBody(BaseModel):
    doc: dict
    version: int  # the version this edit started from


@app.put("/api/me/notes")
def save_notes(body: NotesBody, request: Request, conn: sqlite3.Connection = Depends(db.get_db)):
    row = _current(request, conn)
    clean = notes.sanitize(body.doc)
    if clean is None:
        return JSONResponse({"error": "That isn't a notes document."}, status_code=400)
    text = json.dumps(clean, separators=(",", ":"), ensure_ascii=False)
    if len(text.encode()) > notes.MAX_JSON_BYTES:
        return JSONResponse({"error": "Your notes are too long to save. Split them up a little."}, status_code=413)
    with db.tx(conn):
        n = conn.execute("SELECT json, version, updated_at FROM notes WHERE account_id = ?", (row["id"],)).fetchone()
        current = n["version"] if n else 0
        if body.version != current:
            # Saved from another device since this edit began. Hand back what's
            # there so the player can decide, rather than silently losing either.
            return JSONResponse({
                "error": "Your notes were changed on another device since you started editing.",
                "current": {"doc": json.loads(n["json"]) if n else None, "version": current,
                            "updated_at": n["updated_at"] if n else None},
            }, status_code=409)
        t = db.now()
        conn.execute(
            "INSERT INTO notes (account_id, json, version, updated_at) VALUES (?, ?, ?, ?) "
            "ON CONFLICT(account_id) DO UPDATE SET json = excluded.json, version = excluded.version, "
            "updated_at = excluded.updated_at",
            (row["id"], text, current + 1, t),
        )
    return {"doc": clean, "version": current + 1, "updated_at": t}


MAX_BUILD_BYTES = 300_000


def _comments(conn: sqlite3.Connection, account_id: int) -> list[dict]:
    return [dict(r) for r in conn.execute(
        "SELECT id, build_version, text, created_at FROM build_comments WHERE account_id = ? ORDER BY id",
        (account_id,))]


@app.get("/api/me/build")
def my_build(request: Request, conn: sqlite3.Connection = Depends(db.get_db)):
    row = _current(request, conn)
    b = conn.execute("SELECT json, version, updated_at FROM builds WHERE account_id = ?", (row["id"],)).fetchone()
    comments = _comments(conn, row["id"])
    if b is None:
        return {"build": None, "version": 0, "updated_at": None, "comments": comments}
    return {"build": json.loads(b["json"]), "version": b["version"], "updated_at": b["updated_at"], "comments": comments}


class BuildBody(BaseModel):
    build: dict
    version: int  # the version this edit started from


@app.put("/api/me/build")
def save_build(body: BuildBody, request: Request, conn: sqlite3.Connection = Depends(db.get_db)):
    row = _current(request, conn)
    if not isinstance(body.build.get("ruleset"), str) or not isinstance(body.build.get("levels"), list):
        return JSONResponse({"error": "That isn't a character build."}, status_code=400)
    text = json.dumps(body.build, separators=(",", ":"), ensure_ascii=False)
    if len(text.encode()) > MAX_BUILD_BYTES:
        return JSONResponse({"error": "That build is too large to save."}, status_code=413)
    with db.tx(conn):
        b = conn.execute("SELECT json, version, updated_at FROM builds WHERE account_id = ?", (row["id"],)).fetchone()
        current = b["version"] if b else 0
        if body.version != current:
            return JSONResponse({
                "error": "Your character was changed on another device since you started editing.",
                "current": {"build": json.loads(b["json"]) if b else None, "version": current,
                            "updated_at": b["updated_at"] if b else None},
            }, status_code=409)
        t = db.now()
        conn.execute(
            "INSERT INTO builds (account_id, json, version, updated_at) VALUES (?, ?, ?, ?) "
            "ON CONFLICT(account_id) DO UPDATE SET json = excluded.json, version = excluded.version, "
            "updated_at = excluded.updated_at",
            (row["id"], text, current + 1, t),
        )
        conn.execute("INSERT INTO build_history (account_id, version, json, saved_at) VALUES (?, ?, ?, ?)",
                     (row["id"], current + 1, text, t))
    return {"build": body.build, "version": current + 1, "updated_at": t, "comments": _comments(conn, row["id"])}


@app.get("/images/{name}")
def image(name: str, request: Request, conn: sqlite3.Connection = Depends(db.get_db)):
    row = _current(request, conn)
    if not IMAGE_NAME.match(name):
        raise HTTPException(status_code=404)
    listed = conn.execute(
        "SELECT 1 FROM bundle_images WHERE account_id = ? AND name = ?", (row["id"], name)
    ).fetchone()
    path = config.IMAGES_DIR / name
    # Not in this player's bundle and not on disk look the same from outside.
    if listed is None or not path.is_file():
        raise HTTPException(status_code=404)
    return FileResponse(path, headers={"Cache-Control": "private, max-age=3600"})


@app.get("/site.json")
def site_info(conn: sqlite3.Connection = Depends(db.get_db)):
    # Tells the web app it is running on the portal, not the static export.
    return JSONResponse(
        {"format": 3, "mode": "portal", "campaign": db.get_state(conn, "campaign_name") or "Campaign"},
        headers={"Cache-Control": "no-cache"},
    )


@app.get("/manifest.webmanifest")
def manifest(conn: sqlite3.Connection = Depends(db.get_db)):
    name = db.get_state(conn, "campaign_name") or "Campaign"
    body = {
        "name": name,
        "short_name": name if len(name) <= 14 else "Campaign",
        "description": "Your campaign, between sessions.",
        "start_url": "./",
        "scope": "./",
        "display": "standalone",
        "background_color": "#0d0b09",
        "theme_color": "#15120e",
        "icons": [
            {"src": "icons/icon-192.png", "sizes": "192x192", "type": "image/png"},
            {"src": "icons/icon-512.png", "sizes": "512x512", "type": "image/png"},
            {"src": "icons/icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"},
        ],
    }
    return Response(json.dumps(body), media_type="application/manifest+json",
                    headers={"Cache-Control": "no-cache"})


# ── The web app ───────────────────────────────────────────────────────────────

_NOT_PUBLISHED = HTMLResponse(
    "<!doctype html><meta charset=utf-8><title>Not published yet</title>"
    "<body style='font-family:system-ui;background:#0d0b09;color:#e8dcc8;padding:3em'>"
    "<h1>Nothing here yet</h1><p>Your DM hasn't pushed the portal from DM Forge yet.</p>",
    status_code=503,
)


@app.get("/{path:path}")
def static(path: str):
    if path.startswith("api/"):
        raise HTTPException(status_code=404)
    root = config.SITE_DIR.resolve()
    if not (root / "index.html").is_file():
        return _NOT_PUBLISHED
    target = (root / (path or "index.html")).resolve()
    # Refuse anything that resolves outside the uploaded site (../ and friends).
    if not target.is_relative_to(root) or not target.is_file():
        raise HTTPException(status_code=404)
    if target.name == "index.html" or target.name == "sw.js":
        cache = "no-cache"
    elif target.parent.name == "assets":
        cache = "public, max-age=31536000, immutable"  # vite content-hashes these
    else:
        cache = "public, max-age=3600"
    media_type = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
    if target.suffix == ".js":
        media_type = "text/javascript"  # Windows registries sometimes say text/plain
    return FileResponse(target, media_type=media_type, headers={"Cache-Control": cache})
