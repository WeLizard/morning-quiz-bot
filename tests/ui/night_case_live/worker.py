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
from sqlalchemy import text  # noqa: E402

from application.game_deadlines import GameDeadlineProcessor  # noqa: E402
from application.night_case_runtime import NightCaseDeadlineWorker  # noqa: E402
from config.night_case import NightCaseSettings  # noqa: E402
from storage.database import Database, DatabaseSettings  # noqa: E402

log = logging.getLogger('night_case_live.worker')


async def stamp_health(db, now):
    async with db.transaction() as session:
        row = (await session.execute(text('select active_outage_id from night_runtime_health'))).first()
        await session.execute(text('update night_runtime_health set api_seen_at = :n, worker_seen_at = :n, active_outage_id = null'), {'n': now})
        if row and row[0]:
            await session.execute(text('delete from night_runtime_outages where outage_id = :o and ended_at is null'), {'o': row[0]})
            log.warning('dropped outage %s opened during a jump', row[0])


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
    await stamp_health(db, stand.vnow())
    stand.JUMP_FILE.unlink()
    log.info('jumped to %s', stand.vnow().isoformat())


async def main():
    logging.basicConfig(level='INFO', format='%(asctime)s %(levelname)s %(name)s %(message)s')
    settings = NightCaseSettings.from_env()
    db = Database(DatabaseSettings.from_env())
    processor = GameDeadlineProcessor(db, night_case_worker=NightCaseDeadlineWorker(db, settings, clock=stand.vnow))
    count = 0
    try:
        while True:
            try:
                await serve_jump(db)
                result = await processor.run_once()
                if any(result.values()):
                    log.info('applied %s at %s', result, stand.vnow().isoformat())
            except Exception:
                log.exception('pass failed')
            count += 1
            stand.PASSES_FILE.write_text(str(count), encoding='utf-8')
            await asyncio.sleep(1.5)
    finally:
        await db.dispose()


if __name__ == '__main__':
    asyncio.run(main())
