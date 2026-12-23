"""The admin panel over the stand database (see stand.py): the section of the AI host with the stub as its model.

    NC_LIVE_NARRATOR=1 .venv-local/Scripts/python -m uvicorn admin:create --factory
        --app-dir tests/ui/night_case_live --host 127.0.0.1 --port 4297

Sign in with stand.ADMIN_TOKEN: it opens nothing but this stand.
"""
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import stand  # noqa: E402


def create():
    stand.setup()
    os.environ.update(STORAGE_BACKEND='postgres', ADMIN_ACCESS_TOKEN=stand.ADMIN_TOKEN, ADMIN_ALLOWED_HOSTS='localhost,127.0.0.1')
    os.environ.pop('ADMIN_CREDENTIALS_FILE', None)
    from web.main import app
    return app
