"""«Кто ведёт дело» on the live stand: an AI host bought for the table and the key of a player, from the lobby to the running case.

    python tests/ui/night_case_live/hosts.py bought      # frames in runs/hosts-bought/frames
    python tests/ui/night_case_live/hosts.py own_key
    python tests/ui/night_case_live/hosts.py owner       # the admin screen (admin.py, port 4297): the sale and the stars given back

The walks may go at once.

Needs the stand app and worker with NC_LIVE_NARRATOR=1. Telegram is a stub (app.py: StandStars and /stand/pay), the cloud is closed:
a brought key is kept and shown, but nobody ever sends a request with it.
"""
import re
import shutil
import sys
import time
from pathlib import Path
from types import SimpleNamespace

from playwright.sync_api import expect, sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
import stand  # noqa: E402
from driver import launch, snap  # noqa: E402
from talk import CASE, Party  # noqa: E402

KEY = 'stand-only-not-a-key-7f3a'


class Hosts(Party):
    def __init__(self, browser, run):
        super().__init__(SimpleNamespace(run=run, players=3, heroes='gardener,maid,investigator', case=str(CASE), wrong_accusation=False,
                                         burn=False, solve=False, goals=None, seed=7), browser)
        self.gather()

    def status(self, pl):
        return pl.req('GET', f'/api/night-case/games/{self.game}/ai?identity=guest')

    def until(self, pl, check, what, timeout=40):
        end = time.time() + timeout
        while not check(self.status(pl)):
            assert time.time() < end, f'{what}: {self.status(pl)}'
            time.sleep(.5)

    def panel(self, pl):
        return pl.page.locator('.nc-card').filter(has=pl.page.get_by_role('heading', name='Кто ведёт дело')).last

    def told(self, pl, words):
        expect(self.panel(pl)).to_contain_text(re.compile(words), timeout=20000)

    def choose(self, pl, name):
        self.panel(pl).get_by_role('button', name=re.compile(f'^{name}')).click()
        pl.page.wait_for_timeout(300)

    def settings(self, pl):
        """The running case: the menu of the shell, then «Кто ведёт дело»."""
        self.open(pl)
        self.past_role(pl)
        pl.page.get_by_role('button', name='Меню', exact=True).first.click()
        pl.page.get_by_role('button', name=re.compile('Кто ведёт дело')).first.click()
        self.panel(pl).wait_for(timeout=15000)


def bought(party, shot):
    lead, guest = party.players[:2]
    party.open(lead)
    party.told(lead, 'Ведёт игра')
    assert party.panel(lead).locator('[aria-pressed="true"]').inner_text().startswith('Ведёт игра'), 'the free game is the default'
    shot(lead, '1_lobby')
    party.choose(lead, 'GPT-6 Luna')
    party.told(lead, 'Купить за 100 ★')
    shot(lead, '2_offer')
    lead.click('Начать дело')
    expect(lead.page.get_by_text('Сначала оплати ведущего')).to_be_visible()
    lead.click('Купить за 100 ★')
    party.told(lead, 'Открыть оплату в Telegram')
    shot(lead, '3_invoice')
    party.open(guest)
    party.told(guest, 'выбирает хозяин компании')
    shot(guest, '4_guest')
    assert lead.req('POST', '/stand/pay', {}, viewer=False) == {'status': 'paid'}
    party.told(lead, 'оплачен на всю партию')
    shot(lead, '5_paid')
    lead.click('Начать дело')
    party.until(lead, lambda state: state['purchase']['status'] == 'active' and state['status'] == 'ai', 'the bought host did not come')
    assert 'purchase' not in party.status(guest), 'what was paid and what is left is known to the payer and the host of the company'
    party.settings(lead)
    party.told(lead, 'куплен до конца партии')
    shot(lead, '6_bought')
    assert party.find_and_pin(lead), 'no find for the record beside the words of the host'
    party.open(lead)
    party.past_role(lead)
    lead.page.locator('nav.ncase-tabs button', has_text='Досье').click()
    scene = lead.page.locator('.ncase-host').first
    expect(scene).to_contain_text('Рассказывает ведущий-ИИ', timeout=60000)
    sign = "getComputedStyle(document.querySelector('.ncase-host'), '::before').content"   # asked anew: the page redraws itself
    assert lead.page.evaluate(sign) == 'none', 'the words of the host look like words, not like a row to choose'
    records = lead.page.locator('.ncase-chron li')
    assert records.count() > 1, 'a long account of the host and a short record of the game stand together'
    shot(lead, '6_records')


def own_key(party, shot):
    """After the start anybody at the table brings a key; it stays on their device and is taken back when they want."""
    lead, guest = party.players[:2]
    lead.lobby(party.game, 'start', {'ai': {'mode': 'authored', 'expected_epoch': 0, 'staged_credential_id': None}})
    party.settings(guest)
    party.told(guest, 'Свой ключ нейросети')
    shot(guest, '7_running')
    party.choose(guest, 'Свой ключ')
    guest.page.get_by_label('Провайдер').select_option('cloudru')
    guest.page.get_by_text('Где взять ключ').click()
    guest.page.get_by_label('Ключ API').fill(KEY)
    shot(guest, '8_key')
    assert guest.page.get_by_label('Ключ API').input_value() == KEY, 'a redraw keeps what is typed'
    guest.click('Подключить ключ')
    party.told(guest, 'Работает твой ключ|Твой ключ сейчас не отвечает')
    shot(guest, '9_own_key')
    mine, other = party.status(guest), party.status(lead)
    assert mine['own_key'] and not other['own_key'] and KEY not in str(mine) + str(other), (mine, other)
    guest.click('Забрать свой ключ')
    party.told(guest, 'Свой ключ нейросети')
    party.choose(guest, 'Свой ключ')
    party.told(guest, f'сохранён ключ …{KEY[-4:]}: Cloud.ru, GPT-6 Luna')
    shot(guest, '10_kept')
    kept = "Object.keys(localStorage).filter(name => name.startsWith('qw-night-key')).length"
    assert guest.page.evaluate(kept) == 1
    guest.click('Забыть ключ на этом устройстве')
    party.told(guest, 'Ключ API')
    assert guest.page.evaluate(kept) == 0, 'the key is gone from the device'


ADMIN = f'http://localhost:{stand.PORT + 10}'


def owner(party, shot):
    """The owner puts a model on sale with a real answer as its sample, takes it off, and gives the stars of a party back."""
    lead = party.lead
    offers = lead.req('GET', '/api/night-case/ai/offers?identity=guest', viewer=False)['items']
    lead.req('POST', f'/api/night-case/games/{party.game}/ai/purchase?identity=guest', {'offer_id': offers[0]['id'], 'stars': offers[0]['stars']})
    assert lead.req('POST', '/stand/pay', {}, viewer=False) == {'status': 'paid'}
    page = lead.page = lead.ctx.browser.new_context(viewport={'width': 1280, 'height': 800}, locale='ru-RU').new_page()
    page.goto(ADMIN + '/login')
    page.get_by_label('Первичный ключ доступа').fill(stand.ADMIN_TOKEN)
    page.get_by_role('button', name=re.compile('Войти')).click()
    page.wait_for_url(lambda url: '/login' not in url)   # the first sign-in by the key offers to set a name and a password
    page.goto(ADMIN + '/#night-ai')
    root, said = page.locator('#nightAiContent'), page.locator('#nightAiMessage')
    root.get_by_role('heading', name='Продажа игрокам').wait_for(timeout=20000)
    shot(lead, '11_admin')
    root.get_by_role('button', name='Проверить').first.click()
    root.get_by_role('button', name='Взять в пример').first.click(timeout=60000)
    form = root.locator('form')
    form.get_by_label('Коротко о нейросети').fill('Отвечает быстро и коротко.')
    form.get_by_label('Цена за партию').fill('120')
    expect(form).to_contain_text('Тебе придёт примерно 131 ₽')
    shot(lead, '12_sale')
    form.get_by_role('button', name=re.compile('Сохранить$|Выставить на продажу')).click()
    expect(said).to_contain_text('продаётся')
    sold = [row for row in lead.req('GET', '/api/night-case/ai/offers?identity=guest', viewer=False)['items'] if row['stars'] == 120]
    assert len(sold) == 1 and sold[0]['sample']['answer'].startswith('(стенд)'), sold
    row = root.locator('tr').filter(has_text='120 ★').filter(has_text='Снять с продажи')
    row.get_by_role('button', name='Снять с продажи').click()
    expect(said).to_contain_text('снята с продажи')
    asked = []
    page.on('dialog', lambda dialog: (asked.append(dialog.message), dialog.accept()))
    root.get_by_role('button', name='Вернуть звёзды').first.click()
    expect(said).to_contain_text('вернутся игроку')
    assert 'Отменить возврат нельзя' in asked[0], asked
    party.until(lead, lambda state: state['purchase']['status'] == 'refund_due', 'the stars do not go back')
    shot(lead, '13_refund')


def main():
    walk = {'bought': bought, 'own_key': own_key, 'owner': owner}[sys.argv[1]]
    name = f'hosts-{sys.argv[1]}'
    run = stand.HOME / 'runs' / name
    shutil.rmtree(run, ignore_errors=True)
    issues = {}

    def shot(party, player, name):
        player.page.wait_for_timeout(300)
        for width, height in ((390, 844), (1280, 800)) if walk is not owner and party.panel(player).count() else ():   # the panel alone, close
            player.page.set_viewport_size({'width': width, 'height': height})
            player.page.wait_for_timeout(300)
            (run / 'close').mkdir(parents=True, exist_ok=True)
            party.panel(player).screenshot(path=str(run / 'close' / f'{name}_{width}.png'))
        issues.update(snap(player.page, run / 'frames', name))
    sys.stdout.reconfigure(encoding='utf-8')
    with sync_playwright() as p:
        browser = launch(p)
        try:
            party = Hosts(browser, name)
            party.lead.req('POST', '/stand/shop', {}, viewer=False)
            try:
                walk(party, lambda player, name: shot(party, player, name))
            except Exception:
                for pl in party.players:
                    if pl.page:
                        pl.page.screenshot(path=str(run / f'failed_{pl.key}.png'), full_page=True)
                raise
        finally:
            browser.close()
    if walk is owner:   # the place under the bar of Telegram is a rule of the mini app; the admin screen opens in an ordinary browser
        issues = {name: [row for row in rows if row['kind'] != 'safe-top'] for name, rows in issues.items()}
    assert not any(issues.values()), {name: rows for name, rows in issues.items() if rows}
    print(f'{name}: passed')


if __name__ == '__main__':
    main()
