"""Run pytest against a real PostgreSQL without the full local milestone gate.

The PostgreSQL acceptance tests (``farm_pg_url`` and friends) skip unless ``TEST_DATABASE_URL`` points at
``morning_quiz_test`` on loopback as ``mqb_dev`` (tests/local_database.py checks this before any DDL; every
test then works in its own throwaway schema). This script provides that database:

- if something already listens on 127.0.0.1:55433 (the shared ``mqb-local-dev`` PostgreSQL), it is used as it is;
- otherwise a disposable ``postgres:17-alpine`` container with its data in memory is started on 127.0.0.1:54433 for the
  run and removed afterwards, whatever the outcome. 55433 itself is often inside a range Windows reserves for Hyper-V.

    py -3 scripts/farm_pg_tests.py                       # tests/test_farm_*.py
    py -3 scripts/farm_pg_tests.py tests/test_farm_village_construction.py -k tavern

The Night City tests (tests/test_night_*.py) never touch the shared server: their own guard
(tests/night_case_test_database.py) wants a server of their own on 127.0.0.1:55434, and without it they skip in silence.
When the paths name them, the disposable container is started there and the opt-in AI host tests are switched on:

    py -3 scripts/farm_pg_tests.py tests/test_night_case_nudges_postgres.py

``--jobs N`` runs the test files in N pytest processes on one disposable server. tests/conftest.py rebuilds the database
at the start of every pytest, so here it is migrated once and the rebuild is off (MQB_TEST_DB_RESET=0). The tests of the
AI host always share one process: its settings lock and its default model are one for the whole database.
"""
from concurrent.futures import ThreadPoolExecutor
import os
from pathlib import Path
import socket
import subprocess
import sys
import time
import uuid

HOST, SHARED, SPARE = '127.0.0.1', 55433, 54433     # tests/local_database.LOOPBACK_PORTS
NIGHT = 55434                                       # tests/night_case_test_database.py
USER, PASSWORD, DB = 'mqb_dev', 'local-development-only', 'morning_quiz_test'
IMAGE = 'postgres:17-alpine'


def listening(port):
    with socket.socket() as s:
        s.settimeout(.5)
        return s.connect_ex((HOST, port)) == 0


def docker(*args, check=True):
    return subprocess.run(['docker', *args], check=check, capture_output=True, text=True)


def start(port):
    name = f'mqb-pgtest-{uuid.uuid4().hex[:8]}'
    docker('run', '-d', '--rm', '--name', name, '-p', f'{HOST}:{port}:5432', '--tmpfs', '/var/lib/postgresql/data',
           '-e', f'POSTGRES_USER={USER}', '-e', f'POSTGRES_PASSWORD={PASSWORD}', '-e', f'POSTGRES_DB={DB}', IMAGE)
    # Over TCP: during the first init the image runs a socket-only server and then restarts it (compose.dev.yml).
    for _ in range(120):
        if docker('exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', USER, '-d', DB, check=False).returncode == 0:
            return name
        time.sleep(.5)
    docker('rm', '-f', name, check=False)
    raise SystemExit('PostgreSQL did not become ready in 60 s')


def deal(paths, jobs):
    """Files for every process. The AI host tests stay together: side by side they switch off each other's model."""
    host = [p for p in paths if Path(p.split('::')[0]).name.startswith(('test_night_ai_', 'test_night_case_ai', 'test_night_case_orchestrator', 'test_night_case_talk', 'test_night_group_talk'))]
    rest = [p for p in paths if p not in host]
    free = jobs - bool(host)
    return [part for part in ([host] + [rest[i::free] for i in range(free)] if free else [paths]) if part]


def run_tests(args, paths, jobs, env):
    """pytest over the paths; with several jobs the files are dealt out in turn. 5 = a part had nothing to run."""
    command = [sys.executable, '-m', 'pytest', '-q', '-p', 'no:cacheprovider']
    if jobs < 2 or len(paths) < 2:
        return subprocess.run([*command, *args], env=env).returncode
    options = [a for a in args if a not in paths]
    parts = [subprocess.Popen([*command, *part, *options], env=env, stdout=subprocess.PIPE,
                              stderr=subprocess.STDOUT, text=True, encoding='utf-8') for part in deal(paths, jobs)]
    with ThreadPoolExecutor(len(parts)) as pool:     # every pipe is read at once: a full one would stop its pytest
        outputs = list(pool.map(lambda part: part.communicate()[0], parts))
    print('\n'.join(outputs))
    codes = [part.returncode for part in parts]
    return max((code for code in codes if code not in (0, 5)), default=5 if set(codes) == {5} else 0)


def main(argv):
    jobs = 1
    if '--jobs' in argv:
        at = argv.index('--jobs')
        jobs, argv = int(argv[at + 1]), [*argv[:at], *argv[at + 2:]]
    # a test path is a positional argument that names an existing file or folder (node ids: file::test);
    # values of options such as `-p no:cacheprovider` or `-k name` are not paths
    paths = [a for a in argv if not a.startswith('-') and Path(a.split('::')[0]).exists()]
    if not paths:
        paths = sorted(str(p) for p in Path('tests').glob('test_farm_*.py'))
        argv = [*paths, *argv]
    night = any(Path(a.split('::')[0]).name.startswith('test_night_') for a in paths)
    name, port = None, SHARED
    if not night and jobs == 1 and listening(SHARED):
        print(f'using the PostgreSQL already on {HOST}:{SHARED}')
    else:
        port = NIGHT if night else SPARE      # 55433 is often inside a Windows reserved port range; these are not
        if listening(port):
            raise SystemExit(f'{HOST}:{port} is busy; stop what holds it: these tests need a server of their own there')
        name = start(port)
        print(f'disposable PostgreSQL {name} on {HOST}:{port}')
    url = f'postgresql+asyncpg://{USER}:{PASSWORD}@{HOST}:{port}/{DB}'
    env = dict(os.environ, TEST_DATABASE_URL=url, DATABASE_URL=url, STORAGE_BACKEND='postgres', MODE='testing',
               BOT_TOKEN='', OPENROUTER_API_KEY='', SENTRY_DSN='', PYTHON_DOTENV_DISABLED='1', PYTHONIOENCODING='utf-8',
               PTB_TIMEDELTA='1', ADMIN_ALLOWED_HOSTS='localhost,127.0.0.1,::1')
    try:
        if night:
            env.update(NIGHT_CASE_TEST_DATABASE_URL=url, NIGHT_AI_CONTROL_TESTS='1', NIGHT_AI_ORCHESTRATION_TESTS='1',
                       NIGHT_AI_MIGRATION_TESTS='1')
        if jobs > 1:
            subprocess.run([sys.executable, '-m', 'alembic', 'upgrade', 'head'], env=env, check=True, capture_output=True)
            env['MQB_TEST_DB_RESET'] = '0'
        return run_tests(argv, paths, jobs, env)
    finally:
        if name:
            docker('rm', '-f', name, check=False)
            print(f'removed {name}')


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
