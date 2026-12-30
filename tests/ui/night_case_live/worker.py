"""Deadline worker of the live stand (see stand.py) on the stand clock.

    .venv-local/Scripts/python tests/ui/night_case_live/worker.py

Each pass first serves a jump request (HOME/jump_request.json: {"by": seconds} or {"to": iso}), then runs the normal
deadline pass. A jump moves the clock forward and stamps both heartbeats with the new time, so the health monitor does
not read the jump as an outage (an outage would extend the open window by 1-6 hours). HOME/pass_count.txt grows after
every pass: the bot waits on it.
"""
import asyncio
import json
import logging
import sys
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import stand  # noqa: E402

stand.setup()
from application.game_deadlines import GameDeadlineProcessor  # noqa: E402
from application.night_case_ai_narration import NightAINarrationWorker  # noqa: E402
from application.night_case_runtime import NightCaseDeadlineWorker, NightCaseServiceFactory, NightHousehold  # noqa: E402
from config.night_case import NightCaseSettings  # noqa: E402
from storage.database import Database, DatabaseSettings  # noqa: E402

log = logging.getLogger('night_case_live.worker')


async def serve_jump(db):
    if not stand.JUMP_FILE.exists():
        return
    request = json.loads(stand.JUMP_FILE.read_text(encoding='utf-8'))
    current = stand.offset()
    if 'to' in request:
        target = datetime.fromisoformat(request['to'].replace('Z', '+00:00')).timestamp()
        wanted = target - (stand.vtime() - current)
    else:
        wanted = current + float(request['by'])
    stand.write_offset(max(current, wanted))
    await stand.stamp_health(db)
    stand.JUMP_FILE.unlink()
    log.info('jumped to %s', stand.vnow().isoformat())


async def main():
    logging.basicConfig(level='INFO', format='%(asctime)s %(levelname)s %(name)s %(message)s')
    settings = NightCaseSettings.from_env()
    db = Database(DatabaseSettings.from_env())
    wiring = stand.narrator_wiring()
    factory = NightCaseServiceFactory(settings, clock=stand.vnow, director_template_hash=wiring.director_template_hash if wiring else None,
                                    talk=bool(wiring and wiring.talk_enabled))
    processor = GameDeadlineProcessor(db, night_case_worker=NightCaseDeadlineWorker(db, settings, service_factory=factory, clock=stand.vnow))
    narration = NightAINarrationWorker(db, wiring.dispatcher(db, factory), clock=stand.vnow, talk=wiring.talk_enabled) if wiring else None
    household = NightHousehold(db, factory)
    count = 0
    try:
        while True:
            try:
                await serve_jump(db)
                result = await processor.run_once()
                if any(result.values()):
                    log.info('applied %s at %s', result, stand.vnow().isoformat())
                if await household.run_once():
                    log.info('a hero of the game made a move at %s', stand.vnow().isoformat())
                if narration is not None:
                    # Here and not in a task of its own: a jump waits for a pass, so no scene is left behind unwritten.
                    written = await narration.run_once()
                    if written:
                        log.info('narrated %s at %s', written, stand.vnow().isoformat())
            except Exception:
                log.exception('pass failed')
            count += 1
            stand.PASSES_FILE.write_text(str(count), encoding='utf-8')
            waits = narration is not None and wiring.talk_enabled and await narration.someone_waits()
            await asyncio.sleep(.3 if waits else 1.5)
    finally:
        await db.dispose()


if __name__ == '__main__':
    asyncio.run(main())
