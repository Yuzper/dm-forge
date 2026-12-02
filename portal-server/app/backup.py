"""Consistent snapshot of the database, safe while the apps are running.

    docker compose exec -T dm python -m app.backup            # into /data/backups
    docker compose exec -T dm python -m app.backup /some/dir --keep 30

Only the database needs backing up. Bundles, images and the web app are
re-sent by DM Forge on every push; accounts and the players' notes (and, later,
their builds) exist nowhere else.
"""
import argparse
import sqlite3
from datetime import datetime
from pathlib import Path

from . import config


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("dest", nargs="?", default=str(config.BACKUP_DIR))
    parser.add_argument("--keep", type=int, default=14, help="snapshots to keep (oldest are deleted)")
    args = parser.parse_args()

    dest = Path(args.dest)
    dest.mkdir(parents=True, exist_ok=True)
    target = dest / f"portal-{datetime.now().strftime('%Y%m%d-%H%M%S')}.db"

    src = sqlite3.connect(config.DB_PATH)
    out = sqlite3.connect(target)
    try:
        src.backup(out)  # SQLite's online backup: consistent even mid-write
    finally:
        out.close()
        src.close()

    snapshots = sorted(dest.glob("portal-*.db"))
    for old in snapshots[: max(0, len(snapshots) - args.keep)]:
        old.unlink()
    print(f"Backed up to {target}")


if __name__ == "__main__":
    main()
