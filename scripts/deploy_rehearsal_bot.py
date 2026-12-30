"""Roll the sandbox Telegram bot (Docker) to the commit the sandbox services already run.

    python scripts/deploy_rehearsal.py              # first: services and files on the sandbox
    python scripts/deploy_rehearsal_bot.py --dry-run
    python scripts/deploy_rehearsal_bot.py          # owner's yes: the bot is what players talk to

The bot runs in a Docker container (label com.welizard.purpose=trial-bot), not from the sandbox folder, so
deploy_rehearsal.py does not reach it. This tool:
1. Takes the commit of a clean sandbox stamp: the bot gets exactly the code the services run, whatever has been
   committed since (a note in the documents after a deploy used to stop the tool).
2. Builds a layer over the running bot image with the runtime tree of that commit (``git archive``, the set
   stamp_build.py compares). Python dependencies come from the base image: when requirements.txt changed since the
   running image, the tool stops (the image must be rebuilt from the Dockerfile then).
3. Creates the new container with the running one's environment plus the secrets it shares with the Mini App
   (``SHARED_ENV``, read from /etc/mqb/mini-app.env on the server), mounts and host network, stops the old one and
   starts the new one. It waits for the bot to finish startup (the command menu log line) and rolls back by itself
   when it does not.
4. Keeps the previous container stopped as ``<name>-old`` for a manual rollback, which it prints; older stopped
   bot containers and their images are removed (two versions are kept).
The build folder lives in /tmp on the server and is removed by a trap; the env file never leaves the server.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import shlex
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
import stamp_build  # noqa: E402
from deploy_rehearsal import DEFAULT_REMOTE, git, ssh  # noqa: E402

LABEL = 'com.welizard.purpose=trial-bot'
READY = 'Команды бота установлены'  # modules/bot_commands_setup.py logs it once the bot has started
WAIT_SECONDS = 120
# The Mini App's env (/etc/mqb/mini-app.env) keys the bot must carry too: /delo checks codes issued in the app.
SHARED_ENV = ('MQB_ROOM_CODE_SECRET',)

REMOTE = r'''
set -euo pipefail
old=$1 head=$2 base=$3 ready=$4 wait=$5 shared=$6
d=$(mktemp -d /tmp/mqb-bot-build.XXXXXX)
trap 'rm -rf "$d"' EXIT
mkdir "$d/runtime"
tar -xf - -C "$d/runtime"
cat > "$d/Dockerfile" <<EOF
FROM $base
USER root
COPY --chown=quizbot:quizbot runtime/ /app/
USER quizbot
LABEL com.welizard.purpose=trial-bot com.welizard.base=$base org.opencontainers.image.revision=$head \
      org.opencontainers.image.description="Sandbox trial bot: $base plus the runtime tree of $head"
EOF
image=mqb-trial-bot:serverold-rehearsal-$head new=mqb-trial-bot-$head
docker build -q -t "$image" "$d" > /dev/null
docker inspect "$old" --format '{{range .Config.Env}}{{println .}}{{end}}' | sed '/^$/d' > "$d/env"
chmod 600 "$d/env"
# Secrets the bot shares with the Mini App come from its env file: a code issued in the app must hash the same here.
for key in $shared; do
  line=$(grep -E "^$key=" /etc/mqb/mini-app.env | tail -n 1 || true)
  [ -n "$line" ] || { echo "no $key in /etc/mqb/mini-app.env: the bot cannot read the app's invite codes"; exit 4; }
  sed -i "/^$key=/d" "$d/env"
  printf '%s\n' "$line" >> "$d/env"
done
volumes=()
while IFS=$'\t' read -r src dst rw; do
  [ -n "$src" ] || continue
  volumes+=(-v "$src:$dst$([ "$rw" = true ] || echo :ro)")
done < <(docker inspect "$old" --format '{{range .Mounts}}{{.Source}}{{"\t"}}{{.Destination}}{{"\t"}}{{.RW}}{{println}}{{end}}')
docker rm "$new" > /dev/null 2>&1 || true
docker create --name "$new" --network host --restart unless-stopped "${volumes[@]}" --env-file "$d/env" "$image" > /dev/null
since=$(date -u +%Y-%m-%dT%H:%M:%SZ)
docker update --restart=no "$old" > /dev/null
docker stop "$old" > /dev/null
docker start "$new" > /dev/null
for i in $(seq "$wait"); do
  if docker logs --since "$since" "$new" 2>&1 | grep -q "$ready"; then
    state=$(docker inspect -f '{{.State.Status}}' "$new")
    [ "$state" = running ] && { echo "started $new"; break; }
  fi
  if [ "$(docker inspect -f '{{.State.Status}}' "$new")" = exited ] || [ "$i" = "$wait" ]; then
    echo "--- $new did not start; last log lines:"; docker logs --tail 30 "$new" 2>&1 || true
    docker rm -f "$new" > /dev/null
    docker update --restart=unless-stopped "$old" > /dev/null
    docker start "$old" > /dev/null
    echo "ROLLED BACK to $old"; exit 3
  fi
  sleep 1
done
# Keep two versions: the new one running and the previous one stopped as <name>-old.
for gone in $(docker ps -a --filter label=com.welizard.purpose=trial-bot --filter status=exited --format '{{.Names}}'); do
  [ "$gone" = "$old" ] && continue
  img=$(docker inspect -f '{{.Config.Image}}' "$gone")
  docker rm "$gone" > /dev/null && echo "removed old container $gone"
  docker rmi "$img" > /dev/null 2>&1 && echo "removed old image $img" || true
done
docker rename "$old" "$old-old"
echo "previous: $old-old (stopped)"
'''


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description='Roll the sandbox Telegram bot to the commit of the sandbox.')
    parser.add_argument('--remote', default=DEFAULT_REMOTE, help=f'host:/app/dir (default {DEFAULT_REMOTE})')
    parser.add_argument('--dry-run', action='store_true', help='print the plan only')
    args = parser.parse_args(argv)
    host, app_dir = stamp_build.split_remote(args.remote)

    stamp = json.loads(ssh(host, f'cat {stamp_build.quote(app_dir + "/build_info.json")}'))
    head = stamp['commit']
    if stamp.get('dirty') or subprocess.run(['git', 'merge-base', '--is-ancestor', head, 'HEAD'], cwd=stamp_build.ROOT).returncode:
        raise SystemExit(f'the sandbox runs {stamp["build"]} (dirty: {stamp.get("dirty")}), which is not a clean commit of this '
                         'branch: run scripts/deploy_rehearsal.py first')
    ahead = [f for f in git('diff', '--name-only', head, 'HEAD').splitlines() if stamp_build.is_runtime(f)]
    if ahead:
        print(f'note: {len(ahead)} runtime file(s) of HEAD are not on the sandbox yet and do not go to the bot')
    rows = [line.split('\t') for line in ssh(host, f"docker ps --filter label={LABEL} --format "
                                                   "'{{.Names}}\t{{.Image}}'").splitlines() if line]
    if len(rows) != 1:
        raise SystemExit(f'expected one running trial bot, found {len(rows)}: {rows}')
    old, base = rows[0]
    revision = ssh(host, f"docker inspect -f '{{{{index .Config.Labels \"org.opencontainers.image.revision\"}}}}' "
                         f"{shlex.quote(old)}").strip()
    print(f'bot {old} ({base}, revision {revision or "?"}) -> mqb-trial-bot-{head}')
    if revision == head:
        print('the bot already runs the commit of the sandbox')
        return 0
    if revision and subprocess.run(['git', 'cat-file', '-e', revision], cwd=stamp_build.ROOT).returncode == 0:
        if git('diff', '--name-only', revision, head, '--', 'requirements.txt').strip():
            raise SystemExit(f'requirements.txt changed since {revision}: rebuild the bot image from the Dockerfile')
        changed = [f for f in git('diff', '--name-only', revision, head).splitlines() if stamp_build.is_runtime(f)]
        print(f'{len(changed)} runtime file(s) changed since {revision}')
    else:
        print('the running image has no known revision: the whole runtime tree is laid over it')
    if args.dry_run:
        return 0

    paths = [*stamp_build.RUNTIME_DIRS, *stamp_build.RUNTIME_ROOT_FILES,
             *(f for f in git('ls-tree', '--name-only', head).splitlines() if f.endswith('.py'))]
    payload = subprocess.run(['git', 'archive', '--format=tar', head, '--', *paths], cwd=stamp_build.ROOT,
                             check=True, capture_output=True).stdout
    command = 'bash -c ' + shlex.quote(REMOTE) + ' _ ' + ' '.join(
        shlex.quote(v) for v in (old, head, base, READY, str(WAIT_SECONDS), ' '.join(SHARED_ENV)))
    proc = subprocess.run(['ssh', '-o', 'BatchMode=yes', host, command], input=payload, capture_output=True)
    print(proc.stdout.decode('utf-8', 'replace').rstrip())
    if proc.returncode:
        print(proc.stderr.decode('utf-8', 'replace').rstrip(), file=sys.stderr)
        return proc.returncode
    print(f'rollback: ssh {host} "docker stop mqb-trial-bot-{head} && docker update --restart=no mqb-trial-bot-{head}'
          f' && docker rename {old}-old {old} && docker update --restart=unless-stopped {old} && docker start {old}"')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
