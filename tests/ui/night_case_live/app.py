"""Mini app of the live stand (see stand.py): guest entry, the night case on, the stand clock; registers the cases.

    .venv-local/Scripts/python -m uvicorn app:create --factory --app-dir tests/ui/night_case_live --host 127.0.0.1 --port 4287

Open it as http://localhost:4287 (not 127.0.0.1): guest cookies are shared by all ports of a host, and another
stand's guest cookie on 127.0.0.1 breaks the entry.
"""
import json
import os
import sys
from contextlib import asynccontextmanager
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import stand  # noqa: E402

stand.setup()
ORIGIN = f'http://localhost:{stand.PORT}'
CASES = sorted((stand.REPO / 'content' / 'night_city').glob('*.case.json'))


def create():
    from config.night_case import NightCaseSettings
    from storage.database import Database, DatabaseSettings
    from web.mini_app import MiniAppSettings, create_app
    settings = NightCaseSettings.from_env(os.environ)
    database = Database(DatabaseSettings.from_env())
    app = create_app(database=database, settings=MiniAppSettings('123456:LOCAL_TEST_ONLY_012345678901234567890', ORIGIN, offline=True),
                     dev_guest_access=True, night_case_settings=settings, clock=stand.vtime)
    original = app.router.lifespan_context

    @asynccontextmanager
    async def lifespan(application):
        from application.night_case import NightCaseApplicationService, NightCaseError, OperatorPrincipal
        for path in CASES:
            content = json.loads(path.read_text(encoding='utf-8'))
            try:
                async with database.transaction() as session:
                    await NightCaseApplicationService(session, stand.vnow, settings.registry()).register_case(
                        operator=OperatorPrincipal('live-stand'), content=content, validation_report={}, admission='rehearsal')
            except NightCaseError as error:
                # Registered before is the usual case; another hash at the same version needs a fresh database.
                print(f'{path.name}: {error}', file=sys.stderr)
        async with original(application):
            yield
    app.router.lifespan_context = lifespan
    return app
