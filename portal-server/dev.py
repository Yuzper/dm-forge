"""Run both apps locally for development, over plain http.

    portal-server/.venv/Scripts/python portal-server/dev.py

Player app: http://localhost:8000   DM API: http://localhost:8001
DM token:   dev-token-not-for-production-use

In DM Forge, point the portal at http://localhost:8001 with that token.
"""
import os
import sys
import threading
from pathlib import Path

here = Path(__file__).resolve().parent
os.environ.setdefault("PORTAL_DATA", str(here / ".dev-data"))
os.environ.setdefault("PORTAL_COOKIE_SECURE", "0")
os.environ.setdefault("PORTAL_DM_TOKEN", "dev-token-not-for-production-use")
os.environ.setdefault("PORTAL_PUBLIC_URL", "http://localhost:8000")
sys.path.insert(0, str(here))

import uvicorn  # noqa: E402

# uvicorn only installs signal handlers on the main thread, so the DM app runs
# in a background thread and Ctrl+C stops the player app, which ends the process.
threading.Thread(
    target=uvicorn.run, args=("app.dm_app:app",),
    kwargs={"host": "127.0.0.1", "port": 8001, "log_level": "warning"}, daemon=True,
).start()
uvicorn.run("app.player_app:app", host="127.0.0.1", port=8000)
