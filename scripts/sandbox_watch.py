#!/usr/bin/env python3
"""Watch the sandbox (the farm's live site) and tell the owner in Telegram when something breaks.

Cron of the user on serverold, every five minutes (docs/DEPLOYMENT.md, «Копии базы и сторож»). The chat and the bot come from the
environment of the owner's other watchdog (BOT_TOKEN, CHAT_ID, TELEGRAM_PROXY_URL); the token never reaches the command line.

It speaks about changes only. A problem is told on the second check in a row, so a restart during a rollout stays silent, and is
repeated once a day while it lasts. It runs on the machine it watches: a dead server or a dead line stays unnoticed here.

A name this server cannot look up says nothing about the site or its certificate: those checks stay as they were, and the lookup
itself is one finding of its own, told only when it lasts (2026-12-31: a hiccup of the router came as a certificate alarm).
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import shutil
import socket
import ssl
import subprocess
import sys
from urllib.error import URLError
from urllib.parse import urlsplit
import urllib.request

APP = Path(os.environ.get('MQB_APP_DIR', '/home/lizard/mqb-rehearsal'))
STATE = Path(os.environ.get('MQB_WATCH_STATE', APP / 'logs' / 'sandbox_watch.json'))
SITE = os.environ.get('MQB_WATCH_SITE', 'https://quiz.mr-lizard.ru/app')
CERT_HOSTS = os.environ.get('MQB_WATCH_CERTS', 'quiz.mr-lizard.ru quizzywizzy.duckdns.org bb.mr-lizard.ru').split()
SERVICES = ('mqb-mini-app', 'mqb-game-worker')
BOT_PREFIX = 'mqb-trial-bot-'
CERT_DAYS = 20                          # certbot renews at 30 days left: at 20 it has been failing for ten days
BACKUP_AGE = timedelta(hours=30)
DISK_PERCENT = 88
CONFIRM = 2
NAMES = 'поиск адресов (DNS)'
CONFIRM_BY = {NAMES: 6}                # half an hour: shorter hiccups of the router pass by themselves
UNKNOWN = object()                      # the check could not look: neither a problem nor its end
TIMEOUT = 15


def check_names(hosts=None):
    lost = []
    for host in hosts or dict.fromkeys([urlsplit(SITE).hostname, *CERT_HOSTS]):
        try:
            socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
        except socket.gaierror:
            lost.append(host)
    return f'сервер не может узнать адрес {", ".join(lost)}. Дело не в сертификате: смотреть роутер, интернет или запись домена' if lost else None


def check_site():
    try:
        with urllib.request.urlopen(SITE, timeout=TIMEOUT) as response:
            return None if response.status == 200 else f'сайт отвечает кодом {response.status}'
    except Exception as error:          # any other failure is the answer
        if isinstance(error, URLError) and isinstance(error.reason, socket.gaierror):
            return UNKNOWN
        return f'сайт не открывается: {type(error).__name__}'


def check_certificate(host, now=None):
    try:
        with socket.create_connection((host, 443), timeout=TIMEOUT) as raw:
            with ssl.create_default_context().wrap_socket(raw, server_hostname=host) as tls:
                until = ssl.cert_time_to_seconds(tls.getpeercert()['notAfter'])
    except socket.gaierror:
        return UNKNOWN
    except Exception as error:
        return f'не проверить: {type(error).__name__}'
    days = int((until - (now or datetime.now(timezone.utc)).timestamp()) // 86400)
    return f'истекает через {days} дн., сам не продлился' if days <= CERT_DAYS else None


def check_service(name):
    state = subprocess.run(['systemctl', 'is-active', name], capture_output=True, text=True, timeout=TIMEOUT).stdout.strip()
    return None if state == 'active' else f'служба {state or "не найдена"}'


def check_bot():
    out = subprocess.run(['docker', 'ps', '--filter', f'name={BOT_PREFIX}', '--format', '{{.Status}}'],
                         capture_output=True, text=True, timeout=TIMEOUT).stdout.split('\n')[0]
    if not out:
        return 'контейнер бота не запущен'
    return 'бот не отвечает на проверку' if 'unhealthy' in out else None


def check_backup(folder=None, now=None):
    copies = sorted((folder or APP / 'backups' / 'daily').glob('*.dump'), key=lambda path: path.stat().st_mtime)
    if not copies:
        return 'копий базы нет'
    age = (now or datetime.now(timezone.utc)) - datetime.fromtimestamp(copies[-1].stat().st_mtime, tz=timezone.utc)
    return f'последней копии {int(age.total_seconds() // 3600)} ч.' if age > BACKUP_AGE else None


def check_disk():
    usage = shutil.disk_usage(APP)
    percent = round(100 * usage.used / usage.total)
    return f'занято {percent} %' if percent >= DISK_PERCENT else None


def collect():
    checks = {NAMES: check_names, 'сайт': check_site, 'бот': check_bot, 'копия базы': check_backup, 'диск': check_disk}
    checks.update({f'служба {name}': (lambda name=name: check_service(name)) for name in SERVICES})
    checks.update({f'сертификат {host}': (lambda host=host: check_certificate(host)) for host in CERT_HOSTS})
    found = {}
    for name, check in checks.items():
        try:
            found[name] = check()
        except Exception as error:      # a broken check is a finding, not a silent stop
            found[name] = f'проверка не сработала: {type(error).__name__}'
    return found


def decide(found, previous, today):
    """(new state, messages): a problem is told on its CONFIRM-th check in a row (CONFIRM_BY for some), then once a day; a told one
    says when it ends; an UNKNOWN one stays as it was."""
    state, messages = {}, []
    for name, problem in found.items():
        was = previous.get(name) or {}
        if problem is UNKNOWN:
            if was:
                state[name] = was
            continue
        if not problem:
            if was.get('told'):
                messages.append(f'{name}: снова в порядке')
            continue
        count, told = was.get('count', 0) + 1, was.get('told')
        if count >= CONFIRM_BY.get(name, CONFIRM) and told != today:
            messages.append(f'{name}: {problem}')
            told = today
        state[name] = dict(count=count, told=told, problem=problem)
    return state, messages


def quoted(value):
    """A value of a curl config line: a raw line break or quote inside would end the option."""
    return '"' + value.replace('\\', '\\\\').replace('"', '\\"').replace('\n', '\\n') + '"'


def notify(text):
    token, chat = os.environ.get('BOT_TOKEN'), os.environ.get('CHAT_ID')
    if not token or not chat:
        print(f'[без Telegram] {text}')
        return True
    options = [f'url = "https://api.telegram.org/bot{token}/sendMessage"', f'data-urlencode = {quoted("chat_id=" + chat)}',
               f'data-urlencode = {quoted("text=" + text)}', f'max-time = {TIMEOUT}', 'silent', 'show-error', 'fail', 'output = "/dev/null"']
    if os.environ.get('TELEGRAM_PROXY_URL'):
        options.append(f'proxy = "{os.environ["TELEGRAM_PROXY_URL"]}"')
    sent = subprocess.run(['curl', '--config', '-'], input='\n'.join(options), capture_output=True, text=True, timeout=TIMEOUT + 10)
    if sent.returncode:
        print(f'не отправлено в Telegram, curl {sent.returncode}', file=sys.stderr)
    return sent.returncode == 0


def main():
    try:
        previous = json.loads(STATE.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        previous = {}
    state, messages = decide(collect(), previous, datetime.now(timezone.utc).date().isoformat())
    if messages and not notify('Квиз и ферма\n' + '\n'.join(messages)):
        # Not delivered: keep the old marks, so the next run tells it again.
        for name in set(state) | {name for name, was in previous.items() if was.get('told')}:
            state[name] = {**(state.get(name) or previous[name]), 'told': (previous.get(name) or {}).get('told')}
    STATE.parent.mkdir(parents=True, exist_ok=True)
    draft = STATE.with_suffix('.tmp')
    draft.write_text(json.dumps(state, ensure_ascii=False), encoding='utf-8')
    draft.replace(STATE)
    if state:
        print(datetime.now().isoformat(timespec='seconds'), '; '.join(f'{name}: {row["problem"]}' for name, row in state.items()))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
