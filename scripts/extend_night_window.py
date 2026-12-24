"""Give one running case of «Ночной город» more time in its open window (an owner's exception, e.g. a start late at night).

    MINI_APP_DATABASE_URL=... python scripts/extend_night_window.py --game-id ID --until 2026-12-25T19:00+03:00 \\
        --action-id family-start --operator-id owner --reason "started before sleep"

Only later than the present end, by a day at most, never into the quiet hours. The next window opens when this one ends.
The same --action-id again changes nothing and prints the first answer.
"""
from __future__ import annotations

import argparse
import asyncio
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import secrets
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from application.night_case import NightCaseApplicationService, NightCaseError, NightCaseRegistry, OperatorPrincipal  # noqa: E402
from application.night_case_runtime import utc_now  # noqa: E402
from storage.database import Database, DatabaseSettings, normalize_database_url  # noqa: E402


def parser():
    result = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    for name in ('--game-id', '--until', '--action-id', '--operator-id', '--reason'):
        result.add_argument(name, required=True)
    return result


async def run(args):
    until = datetime.fromisoformat(args.until)
    if until.tzinfo is None:
        raise SystemExit('--until needs a UTC offset, e.g. 2026-12-25T19:00+03:00')
    database = Database(DatabaseSettings(url=normalize_database_url(os.environ['MINI_APP_DATABASE_URL'])))
    # No cursor and no new game here: the pinned case row is read as it was sealed.
    registry = NightCaseRegistry(frozenset(), frozenset(), secrets.token_bytes(32))
    try:
        async with database.transaction() as session:
            return await NightCaseApplicationService(session, utc_now, registry).extend_window(
                operator=OperatorPrincipal(args.operator_id), game_id=args.game_id, action_id=args.action_id,
                until=until.astimezone(timezone.utc), reason=args.reason)
    finally:
        await database.dispose()


def main(argv=None):
    try:
        result = asyncio.run(run(parser().parse_args(argv)))
    except NightCaseError as error:
        print(json.dumps({'error': error.code, 'status': error.status}), file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=False, sort_keys=True))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
