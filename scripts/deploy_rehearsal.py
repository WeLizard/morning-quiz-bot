"""Roll the committed HEAD to the sandbox: changed runtime files only, with a rollback archive and a build stamp.

    python scripts/deploy_rehearsal.py --dry-run     # what would change, nothing touched
    python scripts/deploy_rehearsal.py               # deploy HEAD over the stamped commit on the sandbox

Steps:
1. Reads build_info.json on the sandbox. The deploy starts only from a clean stamp (``dirty: false``) whose commit
   is an ancestor of HEAD, so the diff ``stamp..HEAD`` is exactly what the sandbox lacks.
2. Takes the runtime files of that diff (the set scripts/stamp_build.py compares) plus ``--also`` paths, and the runtime
   files whose server copy is an older commit's: a file that joined the set later was never in a diff.
3. Saves the current server copies of those files into ``backups/deploy-<from>-<to>-<UTC>.tar.gz`` with the list of
   files the deploy adds (``*.added``), keeping the three newest deploy archives. Rollback is printed at the end.
4. Unpacks ``git archive HEAD`` of the files there and removes files deleted in git.
5. Restarts the services when Python changed, stamps the build and checks
   that the services are active and the farm page answers.

Migrations (``alembic/versions``) stop the deploy unless ``--migrate`` is given: then the tool first dumps the sandbox
database (``backups/<tag>-db/before.dump``, docs/DEPLOYMENT.md), copies the files and runs ``alembic upgrade head`` with the
services' environment before the restart. A failed dump or migration stops the deploy before any restart.
Changes the Docker trial bot runs (bot handlers) are listed; scripts/deploy_rehearsal_bot.py rolls the bot (owner's yes).
The tool never touches player data, .env, venv or git-ignored files: the Night City art goes with
scripts/sync_night_assets.py.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
import stamp_build  # noqa: E402  (same folder; shares the runtime file set and ssh helpers)

DEFAULT_REMOTE = 'serverold:/home/lizard/mqb-rehearsal'
SERVICES = ('mqb-mini-app', 'mqb-game-worker', 'mqb-rehearsal-admin')
SITE_HOST = 'quiz.mr-lizard.ru'
KEEP_BACKUPS = 3
DB_CONTAINER, DB_NAME = 'morning-quiz-postgres', 'morning_quiz_rehearsal'   # the sandbox database (docs/DEPLOYMENT.md)
ENV_FILE = '/etc/mqb/mini-app.env'
# Code the Docker trial bot imports; the systemd services above do not run it.
BOT_PATHS = ('bot.py', 'handlers/', 'modules/', 'app_config.py', 'data_manager.py', 'state.py', 'utils.py')
SMOKE = r'''
import hashlib, json, sys, urllib.request
for name, digest in json.loads(sys.argv[2]).items():
    url = '/app' if name.endswith('/index.html') else '/app/' + name.split('/')[-1]
    client = urllib.request.Request('http://127.0.0.1:8081' + url, headers={'Host': sys.argv[1], 'X-Forwarded-Proto': 'https'})
    with urllib.request.urlopen(client, timeout=10) as response:
        if response.status != 200 or hashlib.md5(response.read().replace(b'\r', b'')).hexdigest() != digest:
            raise SystemExit('Client HTTP mismatch: ' + name)
req = urllib.request.Request('http://127.0.0.1:8081/app/farm', headers={'Host': sys.argv[1], 'X-Forwarded-Proto': 'https'})
with urllib.request.urlopen(req, timeout=20) as r:
    body = r.read().decode('utf-8', 'replace')
    print(r.status, 'app.js' in body)
'''


def git(*args: str) -> str:
    return stamp_build.run('git', *args).decode('utf-8')


def ssh(host: str, command: str, data: bytes | None = None, check: bool = True) -> str:
    proc = subprocess.run(['ssh', '-o', 'BatchMode=yes', host, command], input=data, capture_output=True)
    if check and proc.returncode:
        raise SystemExit(f'ssh {host} failed ({proc.returncode}): {proc.stderr.decode("utf-8", "replace").strip()}\n'
                         f'command: {command}')
    return proc.stdout.decode('utf-8', 'replace')


def contained(base: str, cwd=None) -> bool:
    """True when HEAD holds everything the sandbox has: ``base`` is an ancestor of HEAD, or every commit of ``base`` that
    HEAD lacks has an equivalent patch in HEAD (a commit deployed, then replayed on a newer main before the push)."""
    cwd = cwd or stamp_build.ROOT
    if not subprocess.run(['git', 'merge-base', '--is-ancestor', base, 'HEAD'], cwd=cwd).returncode:
        return True
    out = subprocess.run(['git', 'cherry', 'HEAD', base], cwd=cwd, capture_output=True, text=True, check=True).stdout
    return all(line.startswith('- ') for line in out.splitlines())


def plan(base: str, also: list[str]) -> tuple[list[str], list[str]]:
    """(files to copy from HEAD, files to delete) between the stamped commit and HEAD."""
    copy, delete = set(), set()
    for line in git('diff', '--name-status', '--no-renames', base, 'HEAD').splitlines():
        status, _, path = line.partition('\t')
        if not (stamp_build.is_runtime(path) or any(path == a or path.startswith(a.rstrip('/') + '/') for a in also)):
            continue
        (delete if status.startswith('D') else copy).add(path)
    return sorted(copy), sorted(delete)


def in_history(path: str, value: str) -> bool:
    """True when ``value`` is the digest of ``path`` in some commit of HEAD's history."""
    return any(stamp_build.digest(stamp_build.run('git', 'show', f'{rev}:{path}', check=False)) == value
               for rev in git('rev-list', 'HEAD', '--', path).split())


def behind(remote: dict[str, str], head: dict[str, str], taken: set[str], known=in_history) -> tuple[list[str], list[str]]:
    """(runtime files the server lacks or has in an older version, files edited on the server by hand), beyond ``taken``."""
    late = sorted(f for f, value in head.items() if f not in taken and remote.get(f) != value)
    edited = [f for f in late if f in remote and not known(f, remote[f])]
    return [f for f in late if f not in edited], edited


def client_plan(copy, delete, late):
    """Only existing, directly served hub files. Never pick up a side change during a live game."""
    if delete or late or any(not re.fullmatch(r'web/mini_client/[\w.-]+\.(?:html|css|js)', f) for f in copy):
        raise SystemExit('--client-only refuses deletions, catch-up files and non-client changes')
    return sorted(copy, key=lambda f: f.endswith('.html'))


# The live service reads these files on every request. Stage beside each destination for same-filesystem
# replacement, even when /tmp is on tmpfs. The old HTML must work with the new scripts until the last rename.
CLIENT_INSTALL = r'''
import hashlib, io, json, os, shutil, sys, tarfile, tempfile, time
from pathlib import Path
expected = json.loads(sys.argv[1])
restore = len(sys.argv) > 2
if restore:
    if json.loads(Path('build_info.json').read_text())['commit'] not in sys.argv[2:]:
        raise SystemExit('Another version is already deployed')
    expected['build_info.json'] = None
staged = {}
try:
    with tarfile.open(fileobj=io.BytesIO(sys.stdin.buffer.read())) as archive:
        for name, digest in expected.items():
            path = Path(name)
            member = archive.getmember(name)
            if not member.isfile() or path.is_symlink() or not path.is_file():
                raise SystemExit('Client file changed since baseline: ' + name)
            if digest and hashlib.md5(path.read_bytes().replace(b'\r', b'')).hexdigest() != digest:
                if restore and path.read_bytes() == archive.extractfile(member).read():
                    continue
                raise SystemExit('Client file changed since baseline: ' + name)
            with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
                staged[path] = Path(tmp.name)
                shutil.copyfileobj(archive.extractfile(member), tmp)
            shutil.copymode(path, staged[path])
    if restore and 'web/mini_client/index.html' in expected:
        index = Path('web/mini_client/index.html')
        if index in staged:
            os.replace(staged[index], index)
            del staged[index]
        # A previous attempt may have restored HTML and lost its SSH connection during the wait.
        if any(path != Path('build_info.json') for path in staged):
            time.sleep(65)
    for path, tmp in staged.items():
        os.replace(tmp, path)
finally:
    for tmp in staged.values():
        tmp.unlink(missing_ok=True)
'''


def restore_client(archive: str, dry_run: bool):
    match = re.fullmatch(r'backups/deploy-([0-9a-f]{7,40})-([0-9a-f]{7,40})-\d{8}T\d{6}Z\.tar\.gz', archive)
    if not match or match[2] != git('rev-parse', '--short', 'HEAD').strip():
        raise SystemExit('Use the original client deploy checkout and its backup path')
    base, head = match.groups()
    files = client_plan(*plan(base, []), [])
    host, directory = stamp_build.split_remote(DEFAULT_REMOTE)
    q = stamp_build.quote
    expected = stamp_build.head_hashes(files)
    print(f'Restore {head} -> {base} from {archive}, no restart', flush=True)
    if not dry_run:
        ssh(host, f'cd {q(directory)} && python3 -c {q(CLIENT_INSTALL)} {q(json.dumps(expected))} '
                  f'{base} {head} < {q(archive)}')
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description='Deploy the committed HEAD to the sandbox.')
    parser.add_argument('--remote', default=DEFAULT_REMOTE, help=f'host:/app/dir (default {DEFAULT_REMOTE})')
    parser.add_argument('--also', action='append', default=[],
                        help='extra committed path the services read outside the runtime dirs (repeatable)')
    parser.add_argument('--dry-run', action='store_true', help='print the plan only')
    client = parser.add_mutually_exclusive_group()
    client.add_argument('--client-only', action='store_true', help='replace existing hub JS/CSS then HTML, no restarts')
    client.add_argument('--restore-client', metavar='ARCHIVE', help='restore an earlier --client-only backup')
    parser.add_argument('--migrate', action='store_true',
                        help='the diff has migrations: dump the database, then alembic upgrade head before the restart')
    args = parser.parse_args(argv)
    if (args.client_only or args.restore_client) and (args.migrate or args.also or args.remote != DEFAULT_REMOTE):
        parser.error('--client-only is for the default sandbox without --also or --migrate')
    if args.restore_client:
        return restore_client(args.restore_client, args.dry_run)
    host, app_dir = stamp_build.split_remote(args.remote)
    q = stamp_build.quote

    stamp = json.loads(ssh(host, f'cat {q(app_dir + "/build_info.json")}'))
    base = stamp['commit']
    if stamp.get('dirty'):
        raise SystemExit(f'the sandbox stamp {stamp["build"]} is dirty ({len(stamp.get("changed_files", []))} changed, '
                         f'{len(stamp.get("extra_files", []))} extra): deploy by hand or restamp after fixing it')
    head = git('rev-parse', '--short', 'HEAD').strip()
    if not contained(base):
        raise SystemExit(f'the sandbox commit {base} is not an ancestor of HEAD {head}, and some of its commits are not in HEAD')
    copy, delete = plan(base, args.also)
    remote = stamp_build.remote_hashes(host, app_dir)
    late, edited = behind(remote, stamp_build.head_hashes(stamp_build.head_files()), set(copy) | set(delete))
    if edited:
        raise SystemExit('edited on the sandbox by hand, no commit has these versions: ' + ', '.join(edited))
    if args.client_only:
        copy = client_plan(copy, delete, late)
        expected = {f: stamp_build.digest(stamp_build.run('git', 'show', f'{base}:{f}')) for f in copy}
        if any(remote.get(f) != digest for f, digest in expected.items()):
            raise SystemExit('Client files differ from the stamped baseline')
    else:
        copy = sorted(copy + late)
    migrations = [f for f in copy + delete if f.startswith('alembic/versions/')]
    bot = [f for f in copy + delete if f.startswith(BOT_PATHS)]
    restart = any(f.endswith('.py') for f in copy + delete)
    print(f'{args.remote}: {base} -> {head}; copy {len(copy)}, delete {len(delete)}, '
          f'restart: {", ".join(SERVICES) if restart else "no (static only)"}')
    for f in copy:
        print('  +', f, '(the server copy is behind)' if f in late else '')
    for f in delete:
        print('  -', f)
    if bot:
        print(f'note: {len(bot)} file(s) the Docker trial bot runs; roll the bot with scripts/deploy_rehearsal_bot.py '
              '(owner\'s yes).')
    if migrations and not args.migrate:
        raise SystemExit('migrations changed: run with --migrate (dumps the database first), see docs/DEPLOYMENT.md')
    if not copy and not delete:
        print('nothing to deploy')
        return 0
    if args.dry_run:
        return 0

    tag = f'deploy-{base}-{head}-{datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")}'
    archive = f'backups/{tag}.tar.gz'
    listing = '\n'.join(copy + delete + (['build_info.json'] if args.client_only else [])).encode('utf-8') + b'\n'
    # Back up what exists now; remember what is new so a rollback can remove it.
    ssh(host, f'cd {q(app_dir)} && mkdir -p backups && cat > backups/{tag}.files && '
              f'while IFS= read -r f; do [ -e "$f" ] && printf "%s\\n" "$f"; done < backups/{tag}.files > backups/{tag}.existing; '
              f'while IFS= read -r f; do [ -e "$f" ] || printf "%s\\n" "$f"; done < backups/{tag}.files > backups/{tag}.added; '
              f'tar -czf {q(archive)} -T backups/{tag}.existing && rm backups/{tag}.files backups/{tag}.existing', data=listing)
    if args.client_only:
        print(f'rollback: python scripts/deploy_rehearsal.py --restore-client {archive}', flush=True)
    dump = None
    if migrations:   # the documented order: a fresh dump of the sandbox database, then the migration
        dump = f'backups/{tag}-db/before.dump'
        ssh(host, f'cd {q(app_dir)} && mkdir -p backups/{tag}-db && docker exec {DB_CONTAINER} sh -c '
                  f'\'pg_dump -U "$POSTGRES_USER" -Fc {DB_NAME}\' > {q(dump)} && test -s {q(dump)}')
        print(f'database dump: {dump} ({ssh(host, f"cd {q(app_dir)} && du -h {q(dump)} | cut -f1").strip()})')
    if copy:
        payload = subprocess.run(['git', 'archive', '--format=tar', 'HEAD', '--', *copy], cwd=stamp_build.ROOT,
                                 check=True, capture_output=True).stdout
        if args.client_only:
            ssh(host, f'cd {q(app_dir)} && python3 -c {q(CLIENT_INSTALL)} {q(json.dumps(expected))}', data=payload)
        else:
            ssh(host, f'tar -xf - -C {q(app_dir)}', data=payload)
    if delete:
        ssh(host, f'cd {q(app_dir)} && xargs -d "\\n" rm -f --', data='\n'.join(delete).encode('utf-8') + b'\n')
    # Keep the three newest deploy archives (only this tool's own deploy-* files).
    ssh(host, f'cd {q(app_dir)}/backups && ls -1t deploy-*.tar.gz 2>/dev/null | tail -n +{KEEP_BACKUPS + 1} | '
              f'while IFS= read -r a; do rm -f -- "$a" "${{a%.tar.gz}}.added"; done')
    if migrations:
        out = ssh(host, f'cd {q(app_dir)} && sudo -n bash -c \'set -a; . {ENV_FILE} 2>/dev/null; set +a; '
                        f'venv/bin/python -m alembic upgrade head && venv/bin/python -m alembic current\'', check=False)
        print('alembic:', out.strip().splitlines()[-1] if out.strip() else 'no answer')
        if 'head' not in out:
            raise SystemExit(f'the migration failed; services were not restarted. Files: tar -xzf {archive}; '
                             f'database: pg_restore from {dump}')
    if restart:
        ssh(host, 'sudo -n systemctl restart ' + ' '.join(SERVICES))
    stamp_build.main(['--remote', args.remote])
    states = ssh(host, 'systemctl is-active ' + ' '.join(SERVICES), check=False).split()
    verify = stamp_build.head_hashes(copy) if args.client_only else {}
    smoke = ssh(host, f'sleep 3; cd {q(app_dir)} && venv/bin/python - {SITE_HOST} {q(json.dumps(verify))}', data=SMOKE.encode('utf-8'),
                check=False).strip()
    print(f'services: {dict(zip(SERVICES, states))}; farm page: {smoke or "no answer"}')
    if not args.client_only:
        print(f'rollback: ssh {host} "cd {app_dir} && tar -xzf {archive} && xargs -d \'\\n\' rm -f -- < backups/{tag}.added'
              + (f' && sudo -n systemctl restart {" ".join(SERVICES)}"' if restart else '"')
              + f' && python scripts/stamp_build.py --remote {args.remote}')
    if dump:
        print(f'database before the migration: {app_dir}/{dump} (restore with pg_restore into {DB_NAME} if needed)')
    ok = states == ['active'] * len(SERVICES) and smoke.startswith('200 True')
    return 0 if ok else 1


if __name__ == '__main__':
    reconfigure = getattr(sys.stdout, 'reconfigure', None)
    if reconfigure:
        reconfigure(encoding='utf-8', errors='replace')
    raise SystemExit(main())
