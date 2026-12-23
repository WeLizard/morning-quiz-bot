"""Register a «Ночной город» case version in the database the environment points at.

A case is registered once per (meta.id, meta.version) and is immutable: a changed case needs a new meta.version.
The registration carries the structure-scope validation report (scripts/validate_night_case_v2.py) and binds the
art pack built for its exact content hash (web/mini_client/night/sealed/case-<hash>.json), as the services expect.

    python scripts/register_night_case.py                                 # content/night_city/manor_lake.case.json
    python scripts/register_night_case.py path/to/case.json --admission registered
    python scripts/register_night_case.py --check                         # only print id, version, hash and art binding

The database comes from DATABASE_URL (or MINI_APP_DATABASE_URL); in the sandbox run it from the rehearsal folder with
the service environment, e.g. ``sudo bash -c 'set -a; . /etc/mqb/mini-app.env; set +a; venv/bin/python
scripts/register_night_case.py'``. Before the services start on a new case version its hash has to be added to
MQB_NIGHT_CASE_CASE_HASHES: they only allow pinned hashes and refuse to start when the case file matches none.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

DEFAULT_CASE = ROOT / 'content/night_city/manor_lake.case.json'


def structure_report(path: Path) -> dict:
    """The same report validate_night_case_v2.py --scope structure writes (it is what earlier versions carry)."""
    from scripts.validate_night_case_v2 import main as validate
    import tempfile
    with tempfile.TemporaryDirectory(prefix='nc-register-') as folder:
        out = Path(folder) / 'report.json'
        if validate([str(path), '--scope', 'structure', '--output', str(out)]) != 0:
            raise SystemExit(f'structure validation failed: {out.read_text(encoding="utf-8")}')
        return json.loads(out.read_text(encoding='utf-8'))


async def register(path: Path, admission: str) -> None:
    from application.night_case import NightCaseApplicationService, NightCaseError, OperatorPrincipal
    from config.night_case import NightCaseSettings
    from storage.database import Database, DatabaseSettings
    from datetime import datetime, timezone
    if not os.environ.get('DATABASE_URL') and os.environ.get('MINI_APP_DATABASE_URL'):
        os.environ['DATABASE_URL'] = os.environ['MINI_APP_DATABASE_URL']
    content = json.loads(path.read_text(encoding='utf-8'))
    report = structure_report(path)
    settings = NightCaseSettings.from_env(os.environ)
    if report['case_hash'] not in settings.allowed_hashes:
        print(f'note: {report["case_hash"]} is not in MQB_NIGHT_CASE_CASE_HASHES yet; add it before restarting the services',
              file=sys.stderr)
    database = Database(DatabaseSettings.from_env())
    try:
        async with database.transaction() as session:
            service = NightCaseApplicationService(session, lambda: datetime.now(timezone.utc), settings.registry([path]))
            ref = await service.register_case(operator=OperatorPrincipal('register-script'), content=content,
                                              validation_report=report, admission=admission)
    except NightCaseError as error:
        raise SystemExit(f'registration refused: {error}')
    finally:
        await database.dispose()
    print(json.dumps({'case_id': ref.case_id, 'version': ref.case_version, 'content_hash': ref.content_hash,
                      'admission': admission}, ensure_ascii=False))


def check(path: Path) -> None:
    from application import night_art
    from domain.night_case_v2_format import compile_v2, load_v2
    case = compile_v2(load_v2(path.read_bytes()))
    binding = night_art.binding_for_case(case.document()['meta'], case.content_hash)
    print(json.dumps({'case_id': case.case_id, 'version': case.case_version, 'content_hash': case.content_hash,
                      'art': binding}, ensure_ascii=False))
    if binding is None:
        raise SystemExit('no art pack is bound to this content hash: run build_world_pack.py first '
                         '(--rebind-from when only the text changed, --immutable-only for new pictures)')


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description='Register a Night City case version in the configured database.')
    parser.add_argument('case', nargs='?', type=Path, default=DEFAULT_CASE)
    parser.add_argument('--admission', default='rehearsal', choices=('rehearsal', 'registered'))
    parser.add_argument('--check', action='store_true', help='print the case reference and its art binding, touch nothing')
    args = parser.parse_args(argv)
    check(args.case)
    if not args.check:
        asyncio.run(register(args.case, args.admission))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
