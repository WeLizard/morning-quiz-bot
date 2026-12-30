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

from fastapi import Body

sys.path.insert(0, str(Path(__file__).resolve().parent))
import stand  # noqa: E402

stand.setup()
ORIGIN = f'http://localhost:{stand.PORT}'
CASES = sorted((stand.REPO / 'content' / 'night_city').glob('*.case.json'))


async def standing_narrator(database, wiring):
    """What the owner does on the admin screen: save a profile, switch it on, make it the default."""
    from uuid import UUID, uuid4
    from sqlalchemy import select
    from application.night_case_ai import AdminPrincipal
    from storage.night_ai_models import NightAIProfile
    async with database.transaction() as session:
        if await session.scalar(select(NightAIProfile.id).where(NightAIProfile.is_default.is_(True))):
            return
    operator, profile = AdminPrincipal('live-stand'), None
    for method, extra in (('save_profile_revision', {'expected_revision': 0, 'label': 'Стенд', 'secret': None,
                                                     'settings': {'preset': 'generic_openai', 'model_id': 'stub', 'auth_mode': 'none',
                                                                  'endpoint_policy': ['local:stub', 1]}}),
                          ('set_profile_enabled', {'enabled': True}), ('set_default_profile', {})):
        async with database.transaction() as session:
            done = await getattr(wiring.control(session), method)(operator=operator, profile_id=profile,
                                                                  client_request_id=uuid4().hex, **extra)
            profile = profile or UUID(done['result']['profile_id'])


def stand_jump(to: str = Body(embed=True)):
    stand.jump(to)
    return {'now': stand.vnow().isoformat()}


async def telegram_player(app):
    """A player signed in through Telegram, without Telegram: the same synthetic one as in web/dev_mini_app.py."""
    from hashlib import sha256
    from uuid import uuid4
    from web.dev_mini_app import DEMO_USER
    from web.mini_auth import TelegramIdentity
    identity = TelegramIdentity(DEMO_USER, int(stand.vtime()), sha256(uuid4().bytes).hexdigest())
    return app.state.mini_session_response(await app.state.mini_store.create_session(identity))


def create():
    os.environ.setdefault('QW_FARM_ENABLED', '1')
    os.environ.setdefault('QW_FARM_MERCHANT_SECRET', 'live-stand-only-merchant-secret-0123456789')
    from config.night_case import NightCaseSettings
    from storage.database import Database, DatabaseSettings
    from web.mini_app import MiniAppSettings, create_app
    settings = NightCaseSettings.from_env(os.environ)
    database = Database(DatabaseSettings.from_env())
    wiring = stand.narrator_wiring()
    app = create_app(database=database, night_ai_wiring=wiring, settings=MiniAppSettings('123456:LOCAL_TEST_ONLY_012345678901234567890', ORIGIN, offline=True),
                     dev_guest_access=True, night_case_settings=settings, clock=stand.vtime)
    # The robot may run on another machine than the stand: it asks for the jump over HTTP and gets its answer once the worker has served it.
    app.add_api_route('/stand/jump', stand_jump, methods=['POST'])

    @app.post('/stand/telegram')
    async def as_telegram_player():
        return await telegram_player(app)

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
        await stand.stamp_health(database)
        if wiring is not None:
            await standing_narrator(database, wiring)
        async with original(application):
            yield
    app.router.lifespan_context = lifespan
    return app
