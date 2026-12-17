"""Run pytest against a real PostgreSQL without the full local milestone gate.

The PostgreSQL acceptance tests (``farm_pg_url`` and friends) skip unless ``TEST_DATABASE_URL`` points at
``morning_quiz_test`` on loopback as ``mqb_dev`` (tests/local_database.py checks this before any DDL; every
test then works in its own throwaway schema). This script provides that database:

- if something already listens on 127.0.0.1:55433 (the shared ``mqb-local-dev`` PostgreSQL), it is used as it is;
- otherwise a disposable ``postgres:17-alpine`` container with its data in memory is started on 127.0.0.1:54433 for the
  run and removed afterwards, whatever the outcome. 55433 itself is often inside a range Windows reserves for Hyper-V.

    py -3 scripts/farm_pg_tests.py                       # tests/test_farm_*.py
    py -3 scripts/farm_pg_tests.py tests/test_farm_village_construction.py -k tavern
"""
import os
from pathlib import Path
import socket
import subprocess
import sys
import time
import uuid

HOST, SHARED, SPARE = '127.0.0.1', 55433, 54433     # tests/local_database.LOOPBACK_PORTS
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


def main(argv):
    # a test path is a positional argument that names an existing file or folder (node ids: file::test);
    # values of options such as `-p no:cacheprovider` or `-k name` are not paths
    paths = [a for a in argv if not a.startswith('-') and Path(a.split('::')[0]).exists()]
    args = argv if paths else [*sorted(str(p) for p in Path('tests').glob('test_farm_*.py')), *argv]
    name, port = None, SHARED
    if listening(SHARED):
        print(f'using the PostgreSQL already on {HOST}:{SHARED}')
    else:
        port = SPARE      # 55433 is often inside a Windows reserved port range; the spare port is not
        if listening(port):
            raise SystemExit(f'{HOST}:{port} is busy; stop what holds it or start the shared PostgreSQL on {SHARED}')
        name = start(port)
        print(f'disposable PostgreSQL {name} on {HOST}:{port}')
    url = f'postgresql+asyncpg://{USER}:{PASSWORD}@{HOST}:{port}/{DB}'
    env = dict(os.environ, TEST_DATABASE_URL=url, DATABASE_URL=url, STORAGE_BACKEND='postgres', MODE='testing',
               BOT_TOKEN='', OPENROUTER_API_KEY='', SENTRY_DSN='', PYTHON_DOTENV_DISABLED='1', PYTHONIOENCODING='utf-8',
               PTB_TIMEDELTA='1', ADMIN_ALLOWED_HOSTS='localhost,127.0.0.1,::1')
    try:
        return subprocess.run([sys.executable, '-m', 'pytest', '-q', '-p', 'no:cacheprovider', *args], env=env).returncode
    finally:
        if name:
            docker('rm', '-f', name, check=False)
            print(f'removed {name}')


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
