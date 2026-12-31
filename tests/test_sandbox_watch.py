"""The sandbox watchdog: silent through a restart, tells a lasting problem once a day, says when it is over."""
from datetime import datetime, timedelta, timezone
import json
import os
import socket
from urllib.error import URLError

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
    for name in ('check_names', 'check_site', 'check_backup', 'check_disk'):
        monkeypatch.setattr(watch, name, lambda: None)
    monkeypatch.setattr(watch, 'check_bot', lambda: 1 / 0)
    assert watch.collect()['бот'] == 'проверка не сработала: ZeroDivisionError'


def test_a_message_of_several_lines_stays_one_curl_option():
    assert watch.quoted('a\n"b" \\') == '"a\\n\\"b\\" \\\\"'


def no_names(monkeypatch):
    def lost(*args, **kwargs):
        raise socket.gaierror(-3, 'Temporary failure in name resolution')
    monkeypatch.setattr(socket, 'getaddrinfo', lost)
    monkeypatch.setattr(watch, 'SERVICES', ())
    for name in ('check_bot', 'check_backup', 'check_disk'):
        monkeypatch.setattr(watch, name, lambda: None)


def test_a_failed_name_lookup_is_not_a_certificate_problem(monkeypatch):
    no_names(monkeypatch)
    monkeypatch.setattr(watch, 'SITE', 'https://quiz.test/app')
    monkeypatch.setattr(watch, 'CERT_HOSTS', ['quiz.test', 'old.test'])
    found = watch.collect()
    assert found['сайт'] is found['сертификат quiz.test'] is found['сертификат old.test'] is watch.UNKNOWN
    assert 'quiz.test, old.test' in found[watch.NAMES]
    state, told = {}, []
    for _ in range(5):
        state, said = watch.decide(found, state, '2026-12-31')
        told += said
    assert told == []                   # twenty minutes without names: the router comes back by itself
    state, said = watch.decide(found, state, '2026-12-31')
    assert said == [f'{watch.NAMES}: {found[watch.NAMES]}']
    json.dumps(state)
    assert watch.decide({name: None for name in found}, state, '2026-12-31') == ({}, [f'{watch.NAMES}: снова в порядке'])


def test_a_known_problem_stays_known_while_names_are_lost():
    problem = {'count': 7, 'told': '2026-12-31', 'problem': 'истекает через 9 дн., сам не продлился'}
    assert watch.decide({'сертификат a': watch.UNKNOWN}, {'сертификат a': problem}, '2026-12-31') == ({'сертификат a': problem}, [])


def test_a_site_that_refuses_is_still_a_problem(monkeypatch):
    def refused(*args, **kwargs):
        raise URLError(ConnectionRefusedError())
    monkeypatch.setattr(watch.urllib.request, 'urlopen', refused)
    monkeypatch.setattr(watch.socket, 'create_connection', lambda *a, **k: (_ for _ in ()).throw(ConnectionRefusedError()))
    assert watch.check_site() == 'сайт не открывается: URLError'
    assert watch.check_certificate('quiz.test') == 'не проверить: ConnectionRefusedError'
