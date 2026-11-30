"""Settings, read once from the environment.

The two apps read the same variables but only the DM app needs the token, and
compose.yaml only hands it to the DM container: the internet-facing process
never holds the one secret that can rewrite what players see.
"""
import os
from pathlib import Path

DATA_DIR = Path(os.environ.get("PORTAL_DATA", "./data")).resolve()
DB_PATH = DATA_DIR / "portal.db"
IMAGES_DIR = DATA_DIR / "images"
SITE_DIR = DATA_DIR / "site"          # the player web app DM Forge uploads
BACKUP_DIR = DATA_DIR / "backups"

# Off only for local development over plain http — a Secure cookie is never
# sent to http://localhost, so login would silently never stick.
COOKIE_SECURE = os.environ.get("PORTAL_COOKIE_SECURE", "1") != "0"
COOKIE_NAME = "portal_session"
SESSION_DAYS = int(os.environ.get("PORTAL_SESSION_DAYS", "30"))

DM_TOKEN = os.environ.get("PORTAL_DM_TOKEN", "")
# Shown to the DM in DM Forge so they know what address to give players.
PUBLIC_URL = os.environ.get("PORTAL_PUBLIC_URL", "")

# Player-chosen passwords only. Passwords the DM sets are taken as they are:
# the current players already have logins from the static site, and refusing
# those would lock them out on day one.
MIN_PLAYER_PASSWORD = 8
MAX_PASSWORD = 256

MAX_IMAGE_BYTES = 100 * 1024 * 1024
