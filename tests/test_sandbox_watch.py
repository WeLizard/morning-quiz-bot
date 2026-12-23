"""The sandbox watchdog: silent through a restart, tells a lasting problem once a day, says when it is over."""
from datetime import datetime, timedelta, timezone
import json
import os

from scripts import sandbox_watch as watch


def test_a_single_failure_during_a_restart_stays_silent():
    state, said = watch.decide({'сайт': 'не открывается'}, {}, '2026-12-23')
    assert said == []
    assert watch.decide({'сайт': None}, state, '2026-12-23') == ({}, [])


def test_a_lasting_problem_is_told_once_a_day_and_its_end_is_told():
    state, _ = watch.decide({'сайт': 'не открывается'}, {}, '2026-12-23')
    state, said = watch.decide({'сайт': 'не открывается'}, state, '2026-12-23')
    assert said == ['сайт: не открывается']
    state, said = watch.decide({'сайт': 'не открывается'}, state, '2026-12-23')
    assert said == []
    state, said = watch.decide({'сайт': 'не открывается'}, state, '2026-12-24')
    assert said == ['сайт: не открывается']
    assert watch.decide({'сайт': None}, state, '2026-12-24') == ({}, ['сайт: снова в порядке'])


def test_an_undelivered_message_is_told_again(tmp_path, monkeypatch):
    monkeypatch.setattr(watch, 'STATE', tmp_path / 'state.json')
    monkeypatch.setattr(watch, 'collect', lambda: {'сайт': 'не открывается'})
    sent, works = [], [False, True, True]
    monkeypatch.setattr(watch, 'notify', lambda text: sent.append(text) or works.pop(0))
    watch.main()                        # the first failure is not told yet
    watch.main()                        # told, Telegram fails
    watch.main()                        # told again, delivered
    watch.main()
    assert len(sent) == 2
    monkeypatch.setattr(watch, 'collect', lambda: {'сайт': None})
    watch.main()
    assert sent[-1].endswith('сайт: снова в порядке')
    assert json.loads((tmp_path / 'state.json').read_text(encoding='utf-8')) == {}


def test_backup_age(tmp_path):
    now = datetime.now(timezone.utc)
    assert watch.check_backup(tmp_path, now) == 'копий базы нет'
    copy = tmp_path / 'db-2026-12-23.dump'
    copy.write_bytes(b'x')
    assert watch.check_backup(tmp_path, now) is None
    old = (now - timedelta(hours=40)).timestamp()
    os.utime(copy, (old, old))
    assert watch.check_backup(tmp_path, now) == 'последней копии 40 ч.'


def test_a_broken_check_is_a_finding(monkeypatch):
    monkeypatch.setattr(watch, 'CERT_HOSTS', [])
    monkeypatch.setattr(watch, 'SERVICES', ())
    for name in ('check_site', 'check_backup', 'check_disk'):
        monkeypatch.setattr(watch, name, lambda: None)
    monkeypatch.setattr(watch, 'check_bot', lambda: 1 / 0)
    assert watch.collect()['бот'] == 'проверка не сработала: ZeroDivisionError'


def test_a_message_of_several_lines_stays_one_curl_option():
    assert watch.quoted('a\n"b" \\') == '"a\\n\\"b\\" \\\\"'
