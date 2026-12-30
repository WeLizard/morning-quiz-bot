"""A private review copy of the dev Docker stack, run from this checkout or worktree, for frames and live checks.

The shared stand on 4185 (`.claude/launch.json` «mini-app-local») belongs to whoever runs the main checkout; a worktree
that needs its own code on screen starts this copy instead.  It has its own database (a separate compose project),
publishes the app on ``--port`` and puts a small proxy on ``--proxy``: the dev app only accepts the origin
http://127.0.0.1:4185, so the proxy rewrites the request head to that address.  Open the proxy port in the browser.

    python scripts/review_stand.py up [--port 4187] [--proxy 4188] [--date 2027-07-06]
    python scripts/review_stand.py state --level 33 --trips flood_meadows=1,steppe_kurgan=1   # scripts/dev_farm_state.py
    python scripts/review_stand.py date 2027-03-09        # the running stand on another day, the same farm (no day: today again)
    python scripts/review_stand.py down

``--date`` shows the farm on another Moscow day (a festival out of season): the dev container's QW_FARM_DEV_DATE.
``date`` starts the app again with that day and keeps the database; go forward in time, a farm saved later than its day is odd.

A worktree's stand is a compose project of its own (mqb-review-<worktree>); give it ports the main checkout's stand
(4187/4188) does not use, e.g. --port 4189 --proxy 4190.

The dev player appears after the first «Войти как dev-игрок» on the proxy address and the first visit of the farm.
``down`` removes the containers, the database volume, the proxy and every file ``up`` created.  Pick ports nobody uses.
"""
import argparse
import asyncio
import json
import os
import shutil
import signal
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT / '.local' / 'review-stand'
# One stand per checkout: the main checkout keeps «mqb-review»; a linked worktree has a .git file and gets its own compose
# project, so two sessions never share or tear down each other's containers and database (2026-12-12: a worktree's
# «up» would have taken over the main checkout's running stand). Each still needs its own --port/--proxy.
PROJECT = 'mqb-review'
if (ROOT / '.git').is_file() or ROOT.parent.name == 'worktrees':
    PROJECT += '-' + ''.join(c for c in ROOT.name.lower() if c.isalnum())[:24]
CONTAINER = f'{PROJECT}-mini-app-1'
DSN = 'postgresql://mqb_dev:local-development-only@postgres:5432/morning_quiz_dev'
APP_ORIGIN = '127.0.0.1:4185'
CATEGORIES = Path('data/global/categories.json')


def compose(*args):
    return subprocess.run(['docker', 'compose', '-p', PROJECT, '-f', 'compose.dev.yml', '-f', str(WORK / 'compose.yml'), *args],
                          cwd=ROOT, check=False)


def main_checkout():
    """The repository's main checkout (a worktree has no untracked data files of its own)."""
    out = subprocess.run(['git', 'worktree', 'list', '--porcelain'], cwd=ROOT, capture_output=True, text=True, check=True).stdout
    return Path(out.split('\n', 1)[0].removeprefix('worktree ').strip())


def start_app(port):
    if compose('up', '-d', 'mini-app').returncode:
        raise SystemExit('docker compose up failed; run `review_stand.py down` to clean up')
    for _ in range(90):
        try:
            urllib.request.urlopen(f'http://127.0.0.1:{port}/healthz', timeout=2)
            return
        except urllib.error.HTTPError:   # it answers: the host check refuses any address but its own origin
            return
        except OSError:
            time.sleep(1)
    raise SystemExit('the app did not answer /healthz in 90 s')


def date(args):
    if not (WORK / 'stand.json').exists():
        raise SystemExit('no stand is up: run `review_stand.py up --date ...`')
    os.environ['QW_FARM_DEV_DATE'] = args.day or ''
    start_app(json.loads((WORK / 'stand.json').read_text(encoding='utf-8'))['port'])
    print(f'review stand: the day is {args.day or "today"}')


def up(args):
    WORK.mkdir(parents=True, exist_ok=True)
    meta = dict(port=args.port, proxy=args.proxy, copied=False)
    os.environ['QW_FARM_DEV_DATE'] = args.date or ''      # compose.dev.yml passes it to the app (qw_farm/integration.py)
    if not (ROOT / CATEGORIES).exists():          # the stack mounts it read-only; it is untracked, so a worktree lacks it
        source = main_checkout() / CATEGORIES
        if not source.exists():
            raise SystemExit(f'{CATEGORIES} is missing here and in the main checkout')
        (ROOT / CATEGORIES).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, ROOT / CATEGORIES)
        meta['copied'] = True
    (WORK / 'compose.yml').write_text(
        '# scripts/review_stand.py: own database, the app on a private port. Removed by `review_stand.py down`.\n'
        'services:\n  postgres:\n    ports: !reset []\n  mini-app:\n    ports: !override\n'
        f'      - "127.0.0.1:{args.port}:4185"\n', encoding='utf-8', newline='\n')
    (WORK / 'stand.json').write_text(json.dumps(meta), encoding='utf-8')
    start_app(args.port)
    flags = (subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP) if os.name == 'nt' else 0
    log = open(WORK / 'proxy.log', 'ab')
    proc = subprocess.Popen([sys.executable, __file__, 'proxy', '--listen', str(args.proxy), '--target', str(args.port)],
                            cwd=ROOT, stdout=log, stderr=log, stdin=subprocess.DEVNULL, creationflags=flags,
                            start_new_session=os.name != 'nt')
    meta['pid'] = proc.pid
    (WORK / 'stand.json').write_text(json.dumps(meta), encoding='utf-8')
    print(f'review stand: http://127.0.0.1:{args.proxy}/app (app on {args.port}, proxy pid {proc.pid})')


def state(rest):
    os.environ['MSYS_NO_PATHCONV'] = '1'
    sys.exit(subprocess.run(['docker', 'exec', '-w', '/app', CONTAINER, 'python', 'scripts/dev_farm_state.py', '--dsn', DSN, *rest],
                            check=False).returncode)


def down(_args):
    meta = json.loads((WORK / 'stand.json').read_text(encoding='utf-8')) if (WORK / 'stand.json').exists() else {}
    if meta.get('pid'):
        if os.name == 'nt':
            subprocess.run(['taskkill', '/PID', str(meta['pid']), '/T', '/F'], capture_output=True, check=False)
        else:
            try:
                os.kill(meta['pid'], signal.SIGTERM)
            except OSError:
                pass
    if (WORK / 'compose.yml').exists():
        compose('down', '-v')
    if meta.get('copied') and (ROOT / CATEGORIES).exists():
        (ROOT / CATEGORIES).unlink()
        try:
            (ROOT / CATEGORIES).parent.rmdir()
        except OSError:
            pass
    shutil.rmtree(WORK, ignore_errors=True)
    print('review stand removed')


# ---- the proxy: one request per connection, the head rewritten to the app's own origin
async def _pipe(reader, writer):
    try:
        while data := await reader.read(65536):
            writer.write(data)
            await writer.drain()
    except Exception:
        pass
    finally:
        try:
            writer.close()
        except Exception:
            pass


def proxy(args):
    own = f'127.0.0.1:{args.listen}'

    async def handle(cr, cw):
        try:
            head = await cr.readuntil(b'\r\n\r\n')
        except Exception:
            cw.close()
            return
        lines = [ln.replace(own, APP_ORIGIN) for ln in head.decode('latin-1').split('\r\n')
                 if not ln.lower().startswith(('connection:', 'keep-alive:'))]
        lines.insert(1, 'Connection: close')
        sr, sw = await asyncio.open_connection('127.0.0.1', args.target)
        sw.write('\r\n'.join(lines).encode('latin-1'))
        await asyncio.gather(_pipe(cr, sw), _pipe(sr, cw))

    async def serve():
        server = await asyncio.start_server(handle, '127.0.0.1', args.listen)
        async with server:
            await server.serve_forever()

    asyncio.run(serve())


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest='cmd', required=True)
    p = sub.add_parser('up')
    p.add_argument('--port', type=int, default=4187)
    p.add_argument('--proxy', type=int, default=4188)
    p.add_argument('--date', help='YYYY-MM-DD: the farm shows this Moscow day (dev container only)')
    sub.add_parser('state', help='arguments go to scripts/dev_farm_state.py')
    sub.add_parser('date').add_argument('day', nargs='?', help='YYYY-MM-DD; none: today')
    sub.add_parser('down')
    p = sub.add_parser('proxy')
    p.add_argument('--listen', type=int, required=True)
    p.add_argument('--target', type=int, required=True)
    if len(sys.argv) > 1 and sys.argv[1] == 'state':
        state(sys.argv[2:])
    args = parser.parse_args()
    {'up': up, 'date': date, 'down': down, 'proxy': proxy}[args.cmd](args)
