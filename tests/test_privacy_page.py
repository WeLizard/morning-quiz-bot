"""Privacy policy page /app/privacy: served by the Mini App service, no database needed.

The operator and the contact come from MQB_PRIVACY_OPERATOR / MQB_PRIVACY_CONTACT, so personal data stays out of git.
"""
import asyncio
import re
from types import SimpleNamespace

import httpx
import pytest

from web.mini_app import MiniAppSettings, _privacy_contact, create_app

TOKEN = '123456:LOCAL_TEST_ONLY_012345678901234567890'
ORIGIN = 'http://127.0.0.1:4185'


def fetch(*paths):
    # ASGITransport does not run the lifespan, so the page must not touch the database.
    app = create_app(database=SimpleNamespace(), settings=MiniAppSettings(TOKEN, ORIGIN, offline=True), membership=None)

    async def run():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=ORIGIN) as client:
            return [await client.get(path) for path in paths]
    return asyncio.run(run())


def test_page_is_public_html_under_the_strict_page_policy(monkeypatch):
    monkeypatch.delenv('MQB_PRIVACY_OPERATOR', raising=False)
    monkeypatch.delenv('MQB_PRIVACY_CONTACT', raising=False)
    page, css, js, raw = fetch('/app/privacy', '/app/privacy.css', '/app/privacy.js', '/app/privacy.html')
    assert page.status_code == 200 and page.headers['content-type'].startswith('text/html')
    csp = page.headers['content-security-policy']
    # The hub page policy: own styles and scripts only, nothing inline, embeddable in Telegram.
    assert "style-src 'self';" in csp and "script-src 'self'" in csp and 'unsafe-inline' not in csp
    assert 'frame-ancestors https://web.telegram.org' in csp
    html = page.text
    assert 'style=' not in html and '<style' not in html and not re.search(r'<script(?![^>]*\bsrc=)', html)
    assert 'src="http' not in html and 'href="http' not in html
    for asset in ('/app/shell/qw-tokens.css', '/app/shell/qw-shell.js', '/app/privacy.css', '/app/privacy.js'):
        assert asset in html
    for heading in ('Кто отвечает за данные', 'Какие данные мы храним', 'Зачем нам данные', 'Кто видит твои данные',
                    'Кому данные передаются', 'Сколько хранятся данные', 'Как изменить или удалить данные'):
        assert f'<h2>{heading}</h2>' in html
    # Not configured yet: a visible placeholder, never a raw template marker.
    assert '{{' not in html and html.count('class="privacy-todo"') == 1
    # Without a contact the page points to the in-app report form instead of a placeholder.
    assert '<p>Написать можно прямо из приложения: ⚙ → «Сообщить о проблеме».</p>' in html
    assert css.status_code == 200 and 'text/css' in css.headers['content-type']
    assert js.status_code == 200 and 'javascript' in js.headers['content-type']
    assert raw.status_code == 404, 'the template is served only through the route'


def test_operator_and_contact_come_from_the_server_environment(monkeypatch):
    monkeypatch.setenv('MQB_PRIVACY_OPERATOR', '  Оператор <b>Тест</b> & Ко  ')
    monkeypatch.setenv('MQB_PRIVACY_CONTACT', '@quiz_support')
    html = fetch('/app/privacy')[0].text
    assert 'Оператор: Оператор &lt;b&gt;Тест&lt;/b&gt; &amp; Ко.' in html
    assert ('Связаться: <a href="https://t.me/quiz_support">@quiz_support</a>. Ещё можно написать прямо из приложения'
            in html)
    assert 'privacy-todo' not in html


@pytest.mark.parametrize('value, expected', [
    ('@quiz_support', '<a href="https://t.me/quiz_support">@quiz_support</a>'),
    ('owner@example.org', '<a href="mailto:owner@example.org">owner@example.org</a>'),
    ('https://t.me/quiz_support', '<a href="https://t.me/quiz_support">https://t.me/quiz_support</a>'),
    ('Telegram: @quiz_support', 'Telegram: @quiz_support'),
    ('"><script>x</script>@a.ru', '&quot;&gt;&lt;script&gt;x&lt;/script&gt;@a.ru'),
    ('javascript:alert(1)', 'javascript:alert(1)'),
])
def test_contact_links_only_safe_shapes(value, expected):
    assert _privacy_contact(value) == expected
