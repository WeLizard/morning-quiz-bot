"""Run game deadlines independently from the Telegram polling process."""

from __future__ import annotations

import asyncio
import logging
import os
import signal

from application.game_deadlines import GameDeadlineProcessor
from storage.database import Database, DatabaseSettings


def _interval() -> float:
    raw = os.getenv('GAME_WORKER_INTERVAL_SECONDS', '2')
    try:
        value = float(raw)
    except ValueError as error:
        raise SystemExit('GAME_WORKER_INTERVAL_SECONDS must be between 0.25 and 30') from error
    if not 0.25 <= value <= 30:
        raise SystemExit('GAME_WORKER_INTERVAL_SECONDS must be between 0.25 and 30')
    return value


def _night_workers(database, night_settings, logger):
    """Deadline worker, the heroes run by the game and, with ``NIGHT_AI_NARRATION_WORKER=true``, the AI narrator and those who
    serve the live talk: the ear in the companies' groups and the host's call to a quiet table."""
    from application.night_case_runtime import NightCaseDeadlineWorker, NightCaseServiceFactory, NightHousehold
    from web.night_case_ai_wiring import load_night_ai_wiring
    wiring = load_night_ai_wiring(os.environ)
    director = wiring.director_template_hash if wiring is not None else None
    factory = NightCaseServiceFactory(night_settings, director_template_hash=director, talk=wiring is not None and wiring.talk_enabled)
    worker = NightCaseDeadlineWorker(database, night_settings, service_factory=factory)
    household = NightHousehold(database, factory)
    if wiring is None:
        return worker, None, (household,)
    # Purchases are settled while the narration is off too: the money of a silent host has to come back.
    from application.night_case_purchase import NightPurchaseKeeper
    keeper = NightPurchaseKeeper(database, lambda session: wiring.control(session, original_starter_resolver=factory(session).prove_original_starter))
    if director is None:
        return worker, None, (household, keeper)
    from application.night_case_ai_narration import NightAINarrationWorker
    logger.info('Night AI narration worker enabled')
    from application.night_case_talk import NightTableCaller
    from application.night_group_talk import NightGroupTalk
    return (worker, NightAINarrationWorker(database, wiring.dispatcher(database, factory), clock=wiring.clock, talk=wiring.talk_enabled),
            (household, keeper, *((NightGroupTalk(database, factory, clock=wiring.clock), NightTableCaller(database, factory)) if wiring.talk_enabled else ())))


async def main() -> None:
    logging.basicConfig(
        level=os.getenv('LOG_LEVEL', 'INFO').upper(),
        format='%(asctime)s %(levelname)s %(name)s %(message)s',
    )
    logger = logging.getLogger('mqb.game_worker')
    from config.night_case import NightCaseSettings
    from application.night_case_runtime import NightCaseDeadlineWorker
    night_settings = NightCaseSettings.from_env()
    interval = night_settings.poll_seconds if night_settings.enabled else _interval()
    database = Database(DatabaseSettings.from_env())
    stopping = asyncio.Event()
    loop = asyncio.get_running_loop()
    for signum in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(signum, stopping.set)
        except NotImplementedError:
            pass

    beside_tasks = []
    try:
        await database.check_connection()
        logger.info('Game deadline worker started; interval=%.2fs', interval)
        night_worker = narration = None
        talkers = ()
        if night_settings.enabled:
            night_worker, narration, talkers = _night_workers(database, night_settings, logger)
        processor = GameDeadlineProcessor(database, night_case_worker=night_worker)
        # The narrator waits on providers for seconds; it never delays game deadlines nor the words from the groups.
        if narration is not None:
            beside_tasks.append(asyncio.create_task(narration.run_forever(stopping, interval=interval), name='night-narration'))
        for talker in talkers:
            beside_tasks.append(asyncio.create_task(talker.run_forever(stopping), name=type(talker).__name__))
        while not stopping.is_set():
            try:
                await processor.run_once()
            except Exception:
                logger.exception('Deadline pass failed; will retry after the interval')
            try:
                await asyncio.wait_for(stopping.wait(), timeout=interval)
            except TimeoutError:
                pass
    finally:
        stopping.set()
        for task in beside_tasks:
            task.cancel()
            try:
                await asyncio.wait_for(task, timeout=15)
            except (asyncio.CancelledError, TimeoutError):
                pass
        await database.dispose()
        logger.info('Game deadline worker stopped')


if __name__ == '__main__':
    asyncio.run(main())
