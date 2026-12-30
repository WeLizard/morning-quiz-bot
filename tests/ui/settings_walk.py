"""Robot of «Настройки»: goes through every row as a player, changes it, opens the screen again and checks what is kept.

    python tests/ui/settings_walk.py --base http://localhost:4287 --shots .local/settings-shots [--only guest|kept|telegram|linked]

Runs on the live stand (tests/ui/night_case_live/app.py): it lets in guests and one Telegram player. Four players: a guest who has kept
nothing, a guest with a login, a Telegram player, and the same Telegram player signed in by password in a browser.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import secrets
import sys

from playwright.sync_api import expect, sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from ui_check import browser as launch  # noqa: E402

SIZES = ((320, 640), (360, 780), (390, 844), (768, 1024), (1280, 800))
GUEST = {'X-Guest-CSRF': '1'}
KINDS = ('guest', 'kept', 'telegram', 'linked')
CARDS = ['Профиль', 'Уведомления', 'Вид и звук', 'Вход и устройства', 'Настройки внутри игр', 'Приложение']


class Player:
    def __init__(self, browser, base, shots, kind):
        self.base, self.shots, self.kind, self.turn, self.errors = base, shots, kind, 0, []
        # The app counts requests by address: each player has one of his own (the stand believes this header, a site does not).
        self.context = browser.new_context(viewport={'width': 390, 'height': 844}, color_scheme='dark', device_scale_factor=1,
                                           extra_http_headers={'X-Forwarded-For': f'127.0.1.{1 + KINDS.index(kind)}'})
        self.page = self.context.new_page()
        self.page.on('pageerror', lambda error: self.errors.append(str(error)))
        self.identity = 'telegram' if kind == 'telegram' else 'guest'

    def post(self, path, data, ok=(200, 201)):
        answer = self.context.request.post(self.base + path, data=data, headers={'Origin': self.base, 'X-Mini-CSRF': '1', 'X-QW-Farm': '1', **GUEST})
        assert answer.status in ok, f'{path}: {answer.status} {answer.text()[:200]}'
        return answer.json()

    def open(self):
        self.turn += 1
        self.page.goto(f'{self.base}/app?r={self.turn}#settings')
        self.page.locator('.settings-grid').wait_for(timeout=15000)
        self.page.locator('.devices-card .setting').first.wait_for()
        return self.page

    def row(self, title):
        return self.page.locator('.setting').filter(has=self.page.locator('.setting-copy > strong', has_text=title)).first

    def saved(self, path, action):
        with self.page.expect_response(lambda answer: path in answer.url and answer.request.method == 'POST') as reply:
            action()
        assert reply.value.ok, f'{path}: {reply.value.status}'

    def shoot(self, name):
        self.page.wait_for_timeout(250)
        self.page.screenshot(path=str(self.shots / f'{self.kind}-{name}.png'), full_page=True)

    def fits(self, width):
        wide = self.page.evaluate("""() => [...document.querySelectorAll('.settings-grid *, .keep-card *, .settings-exit *')].filter(n => {
            const box = n.getBoundingClientRect(), card = n.closest('section, .settings-exit')?.getBoundingClientRect();
            return box.width && card && (box.right > card.right + 1 || box.left < card.left - 1); }).map(n => n.className + ':' + n.textContent.slice(0, 40)).slice(0, 5)""")
        assert not wide, f'{self.kind}@{width}: sticks out of its card {wide}'
        assert self.page.evaluate('document.documentElement.scrollWidth <= innerWidth'), f'{self.kind}@{width}: the page scrolls sideways'


def looks(player):
    """Every width, then the light and the contrast look."""
    page = player.open()
    assert page.locator('.settings-grid h2').all_inner_texts() == CARDS, page.locator('.settings-grid h2').all_inner_texts()
    for width, height in SIZES:
        page.set_viewport_size({'width': width, 'height': height})
        player.shoot(width)
        player.fits(width)
    page.set_viewport_size({'width': 390, 'height': 844})


def every_row(player):
    page = player.open()
    # The same account comes twice (Telegram, then a browser): the second time it chooses everything anew.
    form, said, night, volume, zone_name = (('Он', 'Ты собрал урожай', 'Нет', '60', 'UTC') if player.kind == 'linked'
                                            else ('Она', 'Ты собрала урожай', 'Только главное', '40', 'Asia/Tokyo'))
    name = player.row('Имя')
    chosen = 'Сыщик ' + player.kind
    name.locator('input').fill(chosen)
    player.saved('/api/account/display-name', lambda: name.get_by_role('button', name='Сохранить имя').click())
    expect(name).to_contain_text('Имя сохранено')
    address = page.locator('.address-setting')
    if address.get_by_role('button', name='Изменить').count():
        address.get_by_role('button', name='Изменить').click()
    player.saved('/api/account/address-form', lambda: address.get_by_text(form, exact=True).click())
    flips = [('Показывать меня в рейтинге', 'rating-visibility'), ('Контрастный режим', 'contrast-mode'), ('Анимации', 'game-preferences'),
             ('Звуки', 'game-preferences')]
    if player.kind in ('telegram', 'linked'):
        flips.append(('Ферма: просьбы соседей', '/api/farm/v1/commands'))
        player.saved('game-preferences', lambda: player.row('«Ночной город»').get_by_text(night, exact=True).click())
    wanted = {}
    for title, path in flips:
        player.row(title).wait_for()
        wanted[title] = not player.row(title).locator('input').is_checked()
        player.saved(path, lambda: player.row(title).locator('.setting-row').click())
    slider = player.row('Громкость музыки').locator('input')
    player.saved('game-preferences', lambda: slider.fill(volume))
    page.locator('.theme-setting').get_by_text('Светлая', exact=True).click()
    zone = player.row('Часовой пояс')
    zone.get_by_role('button', name='Изменить').click()
    zone.locator('select').wait_for()
    player.shoot('zone')
    player.saved('/api/account/timezone', lambda: zone.locator('select').select_option(zone_name))
    # A second look from the server.
    page = player.open()
    assert player.row('Имя').locator('input').input_value() == chosen
    expect(page.locator('.address-setting')).to_contain_text(said)
    for title, _ in flips:
        player.row(title).wait_for()
        assert player.row(title).locator('input').is_checked() == wanted[title], f'{player.kind}: «{title}» is not kept'
    assert player.row('Громкость музыки').locator('input').input_value() == volume
    expect(player.row('Часовой пояс')).to_contain_text(zone_name)
    assert page.locator('.theme-setting [aria-checked=true]').inner_text() == 'Светлая'
    if player.kind in ('telegram', 'linked'):
        assert player.row('«Ночной город»').locator('[aria-checked=true]').inner_text() == night
    page.set_viewport_size({'width': 320, 'height': 640})
    player.shoot('light-contrast-320')
    player.fits(320)
    page.set_viewport_size({'width': 390, 'height': 844})
    player.shoot('light-contrast')
    player.saved('contrast-mode', lambda: player.row('Контрастный режим').locator('.setting-row').click())
    player.shoot('light')
    for hidden in (True, False):
        player.saved('game-preferences', lambda: player.row('Музыка').locator('.setting-row').click())
        expect(player.row('Громкость музыки')).to_be_visible(visible=not hidden)


def games(player):
    """The rows of the games open the settings of these games, not their first screens."""
    page = player.open()
    page.locator('.settings-games').get_by_role('button', name='Ферма').click()
    page.wait_for_url('**/app/farm**')
    page.get_by_text('Кто видит ферму').or_(page.get_by_text('Название фермы')).first.wait_for(timeout=20000)
    player.shoot('farm')
    page = player.open()
    page.locator('.settings-games').get_by_role('button', name='Алхимия').click()
    page.wait_for_url('**/app/alchemy**')
    page.wait_for_timeout(2500)
    player.shoot('alchemy')


def leaving(player):
    page = player.open()
    zone = page.locator('.settings-exit')
    zone.get_by_role('button', name='Выйти').click()
    page.wait_for_timeout(400)
    page.screenshot(path=str(player.shots / f'{player.kind}-exit.png'))   # as the player sees it, over the bottom bar
    hidden = page.evaluate("document.querySelector('.exit-ask').getBoundingClientRect().bottom > document.querySelector('#navigation').getBoundingClientRect().top")
    assert not hidden, 'the question is behind the bottom bar'
    zone.get_by_role('button', name='Остаться').click()
    expect(zone.get_by_role('button', name='Да, выйти')).to_be_hidden()
    zone.get_by_role('button', name='Выйти').click()
    zone.get_by_role('button', name='Да, выйти').click()
    page.locator('.settings-grid').wait_for(state='detached')
    me = '/api/mini/me' if player.identity == 'telegram' else '/api/guest/me'
    assert player.context.request.get(player.base + me).status == 401, 'the session is over'


def walk(base, shots, kind):
    with sync_playwright() as p:
        browser = launch(p)
        player = Player(browser, base, shots, kind)
        login = {'login': 'qa_' + secrets.token_hex(6), 'password': secrets.token_urlsafe(18)}
        if kind in ('guest', 'kept'):
            player.post('/api/guest/start', {})
            if kind == 'kept':
                player.post('/api/account/register', login)
        else:
            player.post('/stand/telegram', {})
        if kind != 'guest':
            player.post(f'/api/farm/v1/start?identity={player.identity}' if kind != 'linked' else '/api/farm/v1/start?identity=telegram', {})
        if kind == 'linked':
            player.post('/api/account/credentials?identity=telegram', login)
            player.context.clear_cookies()
            player.post('/api/account/login', login)
        try:
            looks(player)
            every_row(player)
            if kind != 'guest':
                games(player)
            leaving(player)
            assert not player.errors, player.errors
        except Exception:
            player.shoot('failed')
            raise
        finally:
            browser.close()
    return f'{kind}: every setting is kept, screens at {", ".join(str(w) for w, _ in SIZES)}'


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--base', default='http://localhost:4287')
    parser.add_argument('--shots', default='.local/settings-shots')
    parser.add_argument('--only', choices=KINDS)
    args = parser.parse_args()
    shots = Path(args.shots)
    shots.mkdir(parents=True, exist_ok=True)
    failed = 0
    # The Telegram player and the same player in a browser share one account: one after another.
    groups = [[args.only]] if args.only else [['guest'], ['kept'], ['telegram', 'linked']]

    def group(kinds):
        lines = []
        for kind in kinds:
            try:
                lines.append(walk(args.base, shots, kind))
            except Exception as error:   # the other players still go
                lines.append(f'FAIL {kind}: {type(error).__name__}: {str(error)[:700]}')
        return lines
    with ThreadPoolExecutor(3) as pool:
        for lines in pool.map(group, groups):
            for line in lines:
                failed += line.startswith('FAIL')
                print(line)
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
