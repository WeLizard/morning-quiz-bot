"""Live Night Case stand: the mini app and the deadline worker on a virtual clock over their own dev database.

    python tests/ui/night_case_live/stand.py db        # create and migrate the stand database (dev Postgres only)
    python tests/ui/night_case_live/stand.py clock     # where the stand clock stands now

    app:    .venv-local/Scripts/python -m uvicorn app:create --factory --app-dir tests/ui/night_case_live
            --host 127.0.0.1 --port 4287 --no-proxy-headers          (.claude/launch.json: night-case-live)
    worker: .venv-local/Scripts/python tests/ui/night_case_live/worker.py
    bot:    python tests/ui/night_case_live/bot.py play --players 4  (global Python with Playwright)

Why a stand of its own: the Docker dev stack keeps the night case off, and a window may close early only 30 minutes
after it opened. Here every stand process reads one clock offset, so the bot moves time forward and the worker closes
windows at once. Time only moves forward (database guards reject updated_at going back).

Everything the stand writes (clock offset, jump requests, guest sessions, run reports, shots) lives in HOME
(.local/night-case-live/). It talks only to localhost and to the dev Postgres 127.0.0.1:55433.
A case registers once per (case id, version): a changed case at the same meta.version needs a fresh database
(NC_LIVE_DB=<new name>, then `stand.py db`).
The art (web/mini_client/night/, outside git) has to be in place before the app first starts on a database: the case is
bound to its art pack when it registers, and the app lists the files once at start. Without it every portrait, room and
object stays an icon, and only a fresh database brings them back.
"""
from __future__ import annotations

import os
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
HOME = Path(os.environ.get('NC_LIVE_HOME') or REPO / '.local' / 'night-case-live')
PORT = int(os.environ.get('NC_LIVE_PORT') or 4287)
DB_NAME = os.environ.get('NC_LIVE_DB') or 'mqb_night_live'
DB_HOST = '127.0.0.1:55433'
DB_CONTAINER = 'mqb-local-dev-postgres-1'
DB = f'postgresql+asyncpg://mqb_dev:local-development-only@{DB_HOST}/{DB_NAME}'
ENV = {
    'DATABASE_URL': DB, 'MINI_APP_DATABASE_URL': DB,
    'MQB_NIGHT_CASE_ENABLED': 'true', 'MQB_NIGHT_CASE_STARTS_ENABLED': 'true',
    'MQB_NIGHT_CASE_CURSOR_SECRET': 'local-live-stand-cursor-secret-not-a-real-key',
    'MQB_NIGHT_CASE_READINESS_URL': f'http://127.0.0.1:{PORT}/healthz',
    'TEMP': 'F:/Temp', 'TMP': 'F:/Temp', 'GAME_WORKER_INTERVAL_SECONDS': '2', 'LOG_LEVEL': 'INFO',
}
OFFSET_FILE = HOME / 'clock_offset.txt'
JUMP_FILE = HOME / 'jump_request.json'
PASSES_FILE = HOME / 'pass_count.txt'
HOME.mkdir(parents=True, exist_ok=True)


def setup():
    """Environment of the app and the worker: the stand database, the case on, the repo importable."""
    os.environ.update(ENV)
    sys.path.insert(0, str(REPO))
    os.chdir(REPO)


_cache = [None, 0.0]


def offset():
    try:
        mark = OFFSET_FILE.stat().st_mtime_ns
    except FileNotFoundError:
        return 0.0
    if _cache[0] != mark:
        _cache[:] = [mark, float(OFFSET_FILE.read_text(encoding='utf-8').strip() or 0)]
    return _cache[1]


def vtime():
    return time.time() + offset()


def vnow():
    return datetime.fromtimestamp(vtime(), timezone.utc)


def write_offset(value):
    tmp = OFFSET_FILE.with_suffix('.tmp')
    tmp.write_text(repr(float(value)), encoding='utf-8')
    os.replace(tmp, OFFSET_FILE)


def psql(sql, database=None):
    """One statement on the dev Postgres container; the stand never reaches any other database."""
    return subprocess.run(['docker', 'exec', DB_CONTAINER, 'psql', '-U', 'mqb_dev', '-d', database or DB_NAME,
                           '-tAc', sql], check=True, capture_output=True, text=True, encoding='utf-8').stdout.strip()


def create_database():
    exists = psql(f"select 1 from pg_database where datname = '{DB_NAME}'", 'postgres')
    if not exists:
        psql(f'create database {DB_NAME}', 'postgres')
    venv = REPO / '.venv-local' / 'Scripts' / 'python.exe'
    subprocess.run([str(venv if venv.exists() else sys.executable), '-m', 'alembic', 'upgrade', 'head'],
                   cwd=REPO, env={**os.environ, **ENV}, check=True)
    print(f'{DB_NAME}: {"existed" if exists else "created"}, migrated')


if __name__ == '__main__':
    command = sys.argv[1] if len(sys.argv) > 1 else ''
    if command == 'db':
        create_database()
    elif command == 'clock':
        print(vnow().isoformat(), f'offset {offset():.0f} s')
    else:
        raise SystemExit(__doc__)
