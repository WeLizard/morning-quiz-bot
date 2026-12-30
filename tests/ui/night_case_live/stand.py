"""Live Night Case stand: the mini app and the deadline worker on a virtual clock over their own dev database.

    python tests/ui/night_case_live/stand.py db        # create and migrate the stand database (dev Postgres only)
    python tests/ui/night_case_live/stand.py clock     # where the stand clock stands now

    app:    .venv-local/Scripts/python -m uvicorn app:create --factory --app-dir tests/ui/night_case_live
            --host 127.0.0.1 --port 4287 --no-proxy-headers          (.claude/launch.json: night-case-live)
    worker: .venv-local/Scripts/python tests/ui/night_case_live/worker.py
    bot:    python tests/ui/night_case_live/bot.py play --players 4  (global Python with Playwright)
    week:   .venv-local/Scripts/python tests/ui/night_case_live/week.py fast --players 6   (no browser, minutes)
    admin:  see admin.py (the panel over the stand database, port 4297)

With NC_LIVE_NARRATOR=1 for the app and the worker (and narrator_stub.py running) the stand has an AI host and live talk
in «Гостиная»: the whole real path, but the provider is the stub, so nothing leaves the machine and nothing is paid.

Why a stand of its own: the Docker dev stack keeps the night case off, and a window may close early only 30 minutes
after it opened. Here every stand process reads one clock offset, so the bot moves time forward and the worker closes
windows at once. Time only moves forward (database guards reject updated_at going back).

Everything the stand writes (clock offset, jump requests, guest sessions, run reports, shots) lives in HOME
(.local/night-case-live/). It talks only to localhost and to the dev Postgres 127.0.0.1:55433.
A case registers once per (case id, version): a changed case at the same meta.version needs a fresh database
(NC_LIVE_DB=<new name>, then `stand.py db`).
The app, the worker and the base may run on another machine with only the browser here: NC_LIVE_THERE="<ssh host> <HOME there>
<Postgres container there>" and the port tunnelled to this machine.
The art (web/mini_client/night/, outside git) has to be in place before the app first starts on a database: the case is
bound to its art pack when it registers, and the app lists the files once at start. Without it every portrait, room and
object stays an icon, and only a fresh database brings them back.
"""
from __future__ import annotations

import json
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
NARRATOR = os.environ.get('NC_LIVE_NARRATOR') == '1'
NARRATOR_PORT = PORT + 1000
ADMIN_TOKEN = 'local-live-stand-admin-token-not-a-real-key'
OFFSET_FILE = HOME / 'clock_offset.txt'
JUMP_FILE = HOME / 'jump_request.json'
PASSES_FILE = HOME / 'pass_count.txt'
HOME.mkdir(parents=True, exist_ok=True)
THERE = (os.environ.get('NC_LIVE_THERE') or '').split()     # ssh host, HOME and the Postgres container of a stand on another machine


def there(command, data=''):
    return subprocess.run(['ssh', '-o', 'BatchMode=yes', THERE[0], command], input=data.encode('utf-8'), check=True,
                          capture_output=True).stdout.decode('utf-8').strip()


def setup():
    """Environment of the app and the worker: the stand database, the case on, the repo importable."""
    os.environ.update(ENV)
    if NARRATOR:
        os.environ.update(narrator_env())
    sys.path.insert(0, str(REPO))
    os.chdir(REPO)


def narrator_env():
    """The AI host over the local stub. The keys are fixed: they protect nothing outside this stand."""
    path = HOME / 'narrator_manifest.json'
    # The server's own manifest, so the admin screen shows the real models; only the stub can be reached from here.
    manifest = json.loads((REPO / 'config' / 'night_ai_manifest.json').read_text(encoding='utf-8'))
    manifest['environment_id'] = 'live-stand'
    manifest['policies'].append({
        'policy_id': 'local:stub', 'policy_version': 1, 'base_url': f'http://127.0.0.1:{NARRATOR_PORT}/v1',
        'network_class': 'trusted_local', 'allowed_cidrs': ['127.0.0.1/32'], 'ca_ref': None, 'label': 'Стенд',
        'presets': ['generic_openai'], 'inventory_route': 'none', 'local_model_allowlist': []})
    path.write_text(json.dumps(manifest, ensure_ascii=False), encoding='utf-8')
    keys = json.dumps({'stand': 'c3RhbmQtb25seS1rZXktbm90LWEtc2VjcmV0LTAwMDA='})
    return {'NIGHT_NARRATOR_ENABLED': 'true', 'NIGHT_NARRATOR_EXTERNAL_ALLOWED': 'false', 'NIGHT_AI_NARRATION_WORKER': 'true', 'NIGHT_TALK_ENABLED': 'true',
            'NIGHT_AI_ENVIRONMENT_ID': 'live-stand', 'NIGHT_AI_DEPLOYMENT_ID': 'live-stand', 'NIGHT_AI_MANIFEST_PATH': str(path),
            'NIGHT_AI_MANUAL_PRESETS': 'generic_openai', 'NIGHT_AI_MASTER_KEYS': keys, 'NIGHT_AI_MASTER_ACTIVE_KEY_ID': 'stand',
            'NIGHT_AI_RECEIPT_HMAC_KEY': keys, 'NIGHT_AI_RECEIPT_HMAC_ACTIVE_KEY_ID': 'stand'}


def narrator_wiring():
    """The production wiring on the stand clock; None while the stand has no AI host."""
    if not NARRATOR:
        return None
    from dataclasses import replace
    from web.night_case_ai_wiring import load_night_ai_wiring
    wiring = load_night_ai_wiring(os.environ)
    if wiring is None or not wiring.narration_ready:
        raise SystemExit('the stand narrator configuration is not accepted')
    return replace(wiring, clock=vnow)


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


def passes():
    if THERE:
        return int(there(f'cat {THERE[1]}/{PASSES_FILE.name} 2>/dev/null') or 0)
    try:
        return int(PASSES_FILE.read_text())
    except (FileNotFoundError, ValueError):
        return 0


def settle(n=2, timeout=90):
    """Wait for n worker passes: everything due by the stand clock has been applied."""
    start, end = passes(), time.time() + timeout
    while passes() < start + n:
        if time.time() > end:
            raise TimeoutError('the stand worker runs no passes (tests/ui/night_case_live/worker.py)')
        time.sleep(0.3)


def jump(to):
    """Move the stand clock forward to an ISO time (served by worker.py) and let the worker apply the deadlines."""
    asked = json.dumps({'to': to})
    if THERE:
        path = f'{THERE[1]}/{JUMP_FILE.name}'
        there(f'cat > {path}.new && mv {path}.new {path}', asked)
    else:
        JUMP_FILE.write_text(asked, encoding='utf-8')
    end = time.time() + 90
    while there(f'ls {path} 2>/dev/null || true') if THERE else JUMP_FILE.exists():
        if time.time() > end:
            raise TimeoutError('jump not served: is worker.py running?')
        time.sleep(0.3)
    settle(2)


async def stamp_health(db):
    """Both processes were alive until this moment: neither a jump nor a stopped stand is an outage of the game.

    An outage cannot be deleted (its history is immutable), so one a jump left open is closed as an instant.
    """
    from sqlalchemy import text
    async with db.transaction() as session:
        await session.execute(text('update night_runtime_health set api_seen_at = :n, worker_seen_at = :n, active_outage_id = null'), {'n': vnow()})
        await session.execute(text("update night_runtime_outages set ended_at = started_at + interval '1 millisecond' where ended_at is null"))


def psql(sql, database=None):
    """One statement on the dev Postgres container; the stand never reaches any other database."""
    if THERE:
        return there(f'docker exec -i {THERE[2]} psql -U mqb_dev -d {database or DB_NAME} -tA', sql)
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
