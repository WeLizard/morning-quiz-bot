"""Bring the sandbox's Night City art (``web/mini_client/night/``, outside git) to the local copy.

    python scripts/sync_night_assets.py --dry-run     # what differs, nothing touched
    python scripts/sync_night_assets.py               # copy new and changed files, restart the mini app

The art packs, sealed pointers, world packs and music are git-ignored, so scripts/deploy_rehearsal.py never ships
them. This tool:
1. Compares md5 sums of every file under the local ``web/mini_client/night/`` with the sandbox copy.
2. Saves the sandbox's current copies of the changed files into ``backups/night-assets-<UTC>.tar.gz`` with the list
   of files it adds (``*.added``), keeping the three newest such archives; the rollback is printed at the end.
3. Copies the new and changed files and restarts ``mqb-mini-app``: it lists the night/ files once at start-up
   (``NIGHT_ASSETS`` in web/mini_app.py), so new art answers 404 until the restart.
4. Checks again that nothing differs.

Files only the sandbox has are listed and kept: removing old packs is the owner's decision (MQB-012, В3), and a
sealed case may still point at them. The build stamp does not change: it only counts git-ignored files.
"""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import io
import os
from pathlib import Path
import sys
import tarfile

sys.path.insert(0, str(Path(__file__).resolve().parent))
import stamp_build  # noqa: E402
from deploy_rehearsal import DEFAULT_REMOTE, KEEP_BACKUPS, ssh  # noqa: E402

NIGHT = 'web/mini_client/night'
SERVICE = 'mqb-mini-app'
JUNK = {'Thumbs.db', 'desktop.ini', '.DS_Store'}


def local_sums(root: Path) -> dict[str, str]:
    """{path relative to night/: md5} of the local art; the folder may be a junction to the main checkout."""
    sums = {}
    for folder, _, files in os.walk(root.resolve()):
        for name in files:
            if name in JUNK:
                continue
            path = Path(folder) / name
            sums[path.relative_to(root.resolve()).as_posix()] = hashlib.md5(path.read_bytes()).hexdigest()
    return sums


def remote_sums(host: str, app_dir: str) -> dict[str, str]:
    q = stamp_build.quote
    out = ssh(host, f'cd {q(app_dir + "/" + NIGHT)} && find . -type f -print0 | xargs -0 -r md5sum')
    sums = {}
    for line in out.splitlines():
        digest, _, path = line.partition('  ')
        if path:
            sums[path.removeprefix('./')] = digest
    return sums


def diff(local: dict[str, str], remote: dict[str, str]) -> tuple[list[str], list[str], list[str]]:
    """(new, changed, only on the sandbox)."""
    new = sorted(p for p in local if p not in remote)
    changed = sorted(p for p in local if p in remote and remote[p] != local[p])
    extra = sorted(p for p in remote if p not in local and Path(p).name not in JUNK)
    return new, changed, extra


def payload(root: Path, paths: list[str]) -> bytes:
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode='w') as tar:
        for rel in paths:
            info = tar.gettarinfo(str(root.resolve() / rel), arcname=f'{NIGHT}/{rel}')
            info.uid = info.gid = 0
            info.uname = info.gname = ''
            info.mode = 0o644
            with open(root.resolve() / rel, 'rb') as handle:
                tar.addfile(info, handle)
    return buffer.getvalue()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description='Sync the Night City art (web/mini_client/night) to the sandbox.')
    parser.add_argument('--remote', default=DEFAULT_REMOTE, help=f'host:/app/dir (default {DEFAULT_REMOTE})')
    parser.add_argument('--root', type=Path, default=stamp_build.ROOT / NIGHT, help='local night/ folder')
    parser.add_argument('--dry-run', action='store_true', help='print the plan only')
    args = parser.parse_args(argv)
    host, app_dir = stamp_build.split_remote(args.remote)
    q = stamp_build.quote
    if not args.root.is_dir():
        raise SystemExit(f'no local art at {args.root}')

    local, remote = local_sums(args.root), remote_sums(host, app_dir)
    new, changed, extra = diff(local, remote)
    print(f'{args.remote} {NIGHT}: local {len(local)}, sandbox {len(remote)}; '
          f'new {len(new)}, changed {len(changed)}, only on the sandbox {len(extra)} (kept)')
    for p in new:
        print('  +', p)
    for p in changed:
        print('  ~', p)
    for p in extra[:20]:
        print('  =', p)
    if len(extra) > 20:
        print(f'  = … {len(extra) - 20} more')
    if not new and not changed:
        print('nothing to sync')
        return 0
    if args.dry_run:
        return 0

    tag = f'night-assets-{datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")}'
    archive = f'backups/{tag}.tar.gz'
    listing = '\n'.join(f'{NIGHT}/{p}' for p in new + changed).encode('utf-8') + b'\n'
    ssh(host, f'cd {q(app_dir)} && mkdir -p backups && cat > backups/{tag}.files && '
              f'while IFS= read -r f; do [ -e "$f" ] && printf "%s\\n" "$f"; done < backups/{tag}.files > backups/{tag}.existing; '
              f'while IFS= read -r f; do [ -e "$f" ] || printf "%s\\n" "$f"; done < backups/{tag}.files > backups/{tag}.added; '
              f'tar -czf {q(archive)} -T backups/{tag}.existing && rm backups/{tag}.files backups/{tag}.existing',
        data=listing)
    ssh(host, f'tar -xf - --no-same-owner -C {q(app_dir)}', data=payload(args.root, new + changed))
    ssh(host, f'cd {q(app_dir)}/backups && ls -1t night-assets-*.tar.gz 2>/dev/null | tail -n +{KEEP_BACKUPS + 1} | '
              f'while IFS= read -r a; do rm -f -- "$a" "${{a%.tar.gz}}.added"; done')
    ssh(host, f'sudo -n systemctl restart {SERVICE}')
    left_new, left_changed, _ = diff(local, remote_sums(host, app_dir))
    state = ssh(host, f'sleep 2; systemctl is-active {SERVICE}', check=False).strip()
    print(f'synced {len(new) + len(changed)} file(s); still differ: {len(left_new) + len(left_changed)}; {SERVICE}: {state}')
    print(f'rollback: ssh {host} "cd {app_dir} && tar -xzf {archive} && xargs -d \'\\n\' rm -f -- < backups/{tag}.added'
          f' && sudo -n systemctl restart {SERVICE}"')
    return 0 if state == 'active' and not left_new and not left_changed else 1


if __name__ == '__main__':
    reconfigure = getattr(sys.stdout, 'reconfigure', None)
    if reconfigure:
        reconfigure(encoding='utf-8', errors='replace')
    raise SystemExit(main())
