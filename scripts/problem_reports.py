"""Read player problem reports and automatic client errors from a deployed contour.

Read-only: the query runs in a read-only transaction and never changes statuses.

    # open reports (status new / in_progress) in the sandbox
    python scripts/problem_reports.py

    # also the ones closed in the last 14 days, with screenshots saved locally
    python scripts/problem_reports.py --days 14 --images .local/problem-reports

    # one report in full
    python scripts/problem_reports.py --id 11 --images .local/problem-reports

The script connects with ssh, loads the app's .env there and runs a small asyncpg
query with the app's own venv, so no database port or password leaves the server.
Screenshots are JPEGs named r<report>_<position>.jpg. They may show player data:
keep them in a git-ignored folder (.local/ is ignored) and delete them after use.
"""

from __future__ import annotations

import argparse
import base64
import json
from pathlib import Path
import shlex
import subprocess
import sys

DEFAULT_REMOTE = 'serverold:/home/lizard/mqb-rehearsal'
# Context keys that describe the device rather than the problem.
NOISY_CONTEXT = ('user_agent', 'safe_area', 'content_safe_area', 'css_safe', 'inset_fallback',
                 'tg_version', 'tg_platform', 'language', 'telegram', 'fullscreen', 'screen_size', 'dpr')

REMOTE_QUERY = r'''
import asyncio, base64, json, os, sys
import asyncpg

args = json.loads(sys.argv[1])

async def main():
    url = os.environ['DATABASE_URL'].replace('postgresql+asyncpg://', 'postgresql://')
    conn = await asyncpg.connect(url)
    try:
        async with conn.transaction(readonly=True):
            where, params = [], []
            if args['id'] is not None:
                params.append(args['id']); where.append(f'r.id = ${len(params)}')
            elif not args['all']:
                cond = "r.status <> 'done'"
                if args['days']:
                    params.append(args['days'])
                    cond += (f" OR coalesce(r.last_seen_at, r.created_at) > "
                             f"now() - make_interval(days => ${len(params)})")
                where.append(f'({cond})')
            sql = ('SELECT r.id, r.kind, r.status, r.created_at, r.last_seen_at, r.display_name, '
                   'r.channel, r.build, r.occurrences, r.affected_accounts, r.text, r.context, '
                   '(SELECT count(*) FROM problem_report_images i WHERE i.report_id = r.id) AS images '
                   'FROM problem_reports r'
                   + (' WHERE ' + ' AND '.join(where) if where else '')
                   + ' ORDER BY coalesce(r.last_seen_at, r.created_at) DESC')
            if args['id'] is None:
                params.append(args['limit']); sql += f' LIMIT ${len(params)}'
            rows = await conn.fetch(sql, *params)
            totals = await conn.fetch('SELECT kind, status, count(*) AS n FROM problem_reports '
                                      'GROUP BY 1, 2 ORDER BY 1, 2')
            reports = []
            for row in rows:
                item = dict(row)
                ctx = item['context']
                item['context'] = json.loads(ctx) if isinstance(ctx, str) else (ctx or {})
                for key in ('created_at', 'last_seen_at'):
                    item[key] = item[key].isoformat() if item[key] else None
                if args['images'] and item['images']:
                    imgs = await conn.fetch('SELECT position, data FROM problem_report_images '
                                            'WHERE report_id = $1 ORDER BY position', item['id'])
                    item['image_data'] = [[i['position'], base64.b64encode(i['data']).decode()]
                                          for i in imgs]
                reports.append(item)
        print(json.dumps({'totals': [dict(t) for t in totals], 'reports': reports},
                         ensure_ascii=False, default=str))
    finally:
        await conn.close()

asyncio.run(main())
'''


def fetch(remote: str, query_args: dict) -> dict:
    host, _, app_dir = remote.partition(':')
    if not host or not app_dir:
        raise SystemExit(f'--remote must look like host:/app/dir, got {remote!r}')
    command = (f'cd {shlex.quote(app_dir)} && set -a && . ./.env && set +a && '
               f'venv/bin/python - {shlex.quote(json.dumps(query_args))}')
    proc = subprocess.run(['ssh', '-o', 'BatchMode=yes', host, command], input=REMOTE_QUERY.encode(),
                          capture_output=True)
    if proc.returncode:
        raise SystemExit(f'ssh {host} failed ({proc.returncode}): '
                         f'{proc.stderr.decode("utf-8", "replace").strip()}')
    return json.loads(proc.stdout.decode('utf-8'))


def format_report(item: dict, full: bool) -> str:
    when = item['last_seen_at'] or item['created_at']
    head = (f"#{item['id']} [{item['kind']}/{item['status']}] {when[:16].replace('T', ' ')} UTC"
            f" · build {item['build']} · {item['display_name'] or '—'} ({item['channel']})")
    if item['kind'] == 'auto_error':
        head += f" · ×{item['occurrences']}, аккаунтов {item['affected_accounts']}"
    if item['images']:
        head += f" · скриншотов {item['images']}"
    text = item['text'] if full else item['text'][:600]
    ctx = {k: v for k, v in item['context'].items() if full or k not in NOISY_CONTEXT}
    ctx_line = json.dumps(ctx, ensure_ascii=False)
    if not full and len(ctx_line) > 800:
        ctx_line = ctx_line[:800] + '…'
    return f'{head}\n  {text}\n  context: {ctx_line}'


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description='Read problem reports from a deployed contour (read-only).')
    parser.add_argument('--remote', default=DEFAULT_REMOTE,
                        help=f'host:/app/dir with .env and venv (default {DEFAULT_REMOTE})')
    parser.add_argument('--id', type=int, help='show one report in full')
    parser.add_argument('--days', type=int, default=0, help='also include reports closed in the last N days')
    parser.add_argument('--all', action='store_true', help='every report, any status')
    parser.add_argument('--limit', type=int, default=50)
    parser.add_argument('--images', type=Path, help='save screenshots into this folder')
    parser.add_argument('--json', action='store_true', help='print the raw JSON (without image data)')
    args = parser.parse_args(argv)

    data = fetch(args.remote, {'id': args.id, 'days': args.days, 'all': args.all,
                               'limit': args.limit, 'images': bool(args.images)})
    saved = []
    for item in data['reports']:
        for position, b64 in item.pop('image_data', []):
            args.images.mkdir(parents=True, exist_ok=True)
            path = args.images / f"r{item['id']}_{position}.jpg"
            path.write_bytes(base64.b64decode(b64))
            saved.append(path)
    if args.json:
        print(json.dumps(data, ensure_ascii=False, indent=2))
        return 0
    totals = ', '.join(f"{t['kind']}/{t['status']}: {t['n']}" for t in data['totals']) or 'пусто'
    print(f'{args.remote} — всего: {totals}')
    if not data['reports']:
        print('Подходящих отчётов нет.')
    for item in data['reports']:
        print()
        print(format_report(item, full=args.id is not None))
    if saved:
        print(f'\nСкриншоты: {len(saved)} в {args.images}')
    return 0


if __name__ == '__main__':
    reconfigure = getattr(sys.stdout, 'reconfigure', None)
    if reconfigure:  # Windows consoles default to a legacy code page
        reconfigure(encoding='utf-8')
    sys.exit(main())
