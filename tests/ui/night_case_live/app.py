"""Mini app of the live stand (see stand.py): guest entry, the night case on, the stand clock; registers the cases.

    .venv-local/Scripts/python -m uvicorn app:create --factory --app-dir tests/ui/night_case_live --host 127.0.0.1 --port 4287

Open it as http://localhost:4287 (not 127.0.0.1): guest cookies are shared by all ports of a host, and another
stand's guest cookie on 127.0.0.1 breaks the entry.
"""
import asyncio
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


class StandStars:
    """Telegram for the stand: a link that leads nowhere. What the bot writes after a payment is written by /stand/pay."""
    asked = None

    async def link(self, **asked):
        self.asked = asked
        return 'https://t.me/$stand-' + asked['payload'][:8]


# Every model of the operator's list (config/night_ai_manifest.json) that sells through one key: the screen as the players will see it.
SHOP = (('GPT-6 Luna', 100, 'Отвечает быстро и коротко.', 'Чайник остыл час назад, а на подносе всё ещё три чашки. Кто-то пил здесь после полуночи. Заглянете в буфетную?'),
        ('DeepSeek V4.1 Flash', 100, 'Хорошо держит нить разговора.', 'Чай подадут. Только сначала скажите: вы слышали, как ночью скрипнула дверь библиотеки?'),
        ('GLM-5.3 Flash', 100, '', None), ('Qwen4 35B', 100, '', None),
        ('GigaChat 4', 200, 'Российская нейросеть. Пишет спокойно и подробно.', None), ('Gemini 3.1 Flash Lite', 200, '', None),
        ('Claude Haiku 4.5', 600, 'Самая живая речь в этом списке.', 'Чай — это мысль. Только сахарница почему-то полна сухого песка, а горничная отводит глаза.'))


async def open_shop(database, wiring):
    """What the owner does on the admin screen to sell AI hosts: prices on the profile of the stub, and no free host for everybody."""
    from uuid import uuid4
    from sqlalchemy import select
    from application.night_case_ai import AdminPrincipal
    from application.night_case_purchase import NightCasePurchases
    from storage.night_ai_models import NightAIOffer, NightAIProfile
    operator = AdminPrincipal('live-stand')
    async with database.transaction() as session:
        control = wiring.control(session)
        profile = await session.scalar(select(NightAIProfile.id).where(NightAIProfile.scope == 'admin'))
        if not await session.scalar(select(NightAIOffer.id).limit(1)):
            for title, stars, about, answer in SHOP:
                await NightCasePurchases(control).save_offer(operator=operator, offer_id=None, profile_id=profile, title=title, about=about, stars=stars,
                    max_requests=1200, enabled=True, sample=answer and {'asked': 'Скучно что-то. Может, чаю?', 'answer': answer})
        await control.set_default_profile(operator=operator, profile_id=None, client_request_id=uuid4().hex)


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
    if wiring is not None:
        # The screens see an open cloud, so a player can bring a key; every gateway stays closed and nothing leaves this machine.
        from web.night_case_ai_wiring import NightAIWiring
        honest = NightAIWiring.views

        def views(self, session, service):
            view = honest(self, session, service)
            view.external_enabled = True
            return view
        NightAIWiring.views = views
    app = create_app(database=database, night_ai_wiring=wiring, settings=MiniAppSettings('123456:LOCAL_TEST_ONLY_012345678901234567890', ORIGIN, offline=True),
                     dev_guest_access=True, night_case_settings=settings, clock=stand.vtime)
    # The robot may run on another machine than the stand: it asks for the jump over HTTP and gets its answer once the worker has served it.
    app.add_api_route('/stand/jump', stand_jump, methods=['POST'])

    @app.post('/stand/telegram')
    async def as_telegram_player():
        return await telegram_player(app)

    app.state.telegram_stars = StandStars()

    shop_lock = asyncio.Lock()

    @app.post('/stand/shop')
    async def shop():
        async with shop_lock:   # two robots may open it at once
            await open_shop(database, wiring)
        return {}

    @app.post('/stand/pay')
    async def pay():
        """The last invoice is paid: exactly what the bot does (handlers/night_purchase_handlers.py)."""
        from uuid import UUID, uuid4
        from application.night_case_purchase import check_payment, record_payment
        asked = app.state.telegram_stars.asked
        purchase, now = UUID(asked['payload']), stand.vnow()
        async with database.transaction() as session:
            refused = await check_payment(session, purchase_id=purchase, stars=asked['stars'], now=now)
        if refused:
            return {'refused': refused}
        async with database.transaction() as session:
            row = await record_payment(session, purchase_id=purchase, payer_id=700100200, stars=asked['stars'], charge_id=uuid4().hex, now=now)
            return {'status': row.status}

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
