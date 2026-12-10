"""Frames of the farm on a running dev stand (scripts/review_stand.py or the shared 4185), for the visual check before a release.

    python tests/ui/farm_shots.py --base http://127.0.0.1:4188 --out F:/Temp/farm-shots main      # the farm screen and its menu
    python tests/ui/farm_shots.py --base http://127.0.0.1:4188 --out F:/Temp/farm-shots lands     # «Плетёнка» and «Корень марены»
    python tests/ui/farm_shots.py --base http://127.0.0.1:4188 --out F:/Temp/farm-shots pack      # «Вьюк на двоих» with a guest

``pack`` needs a second player: the review stand started with MQB_DEV_GUEST_ENABLED=1 (guests on); the scenario opens a guest
in a second browser context, makes the two farms neighbours and sets both up through ``review_stand.py state --farm``.

Every scenario runs at the sizes of AGENTS.md (360x780 and 384x832 with the Telegram top inset of 48 px, 375x812, 390x844,
1280x800), day and night, and prints the page errors at the end.  The dev player logs in by itself.  A scenario is a function
``scenario_<name>(page, tag, full)``; ``full`` is true for the sizes where the whole flow is played.
Needs Playwright for Python and Chromium (FARM_SHOTS_CHROMIUM or the Playwright default).
"""
import argparse
import json
import math
import os
import subprocess
import sys
from collections import Counter
from pathlib import Path

from playwright.sync_api import sync_playwright

SIZES = [((360, 780), True), ((384, 832), True), ((375, 812), False), ((390, 844), False), ((1280, 800), False)]
FULL = {(390, 844), (1280, 800)}
API = '/api/farm/v1'
OUT = Path('.')
BASE = ''
ROOT = Path(__file__).resolve().parents[2]
INSET = {'top': 0}


def shot(page, name, tag):
    page.wait_for_timeout(400)
    page.screenshot(path=str(OUT / f'{name}-{tag}.png'))


def identity(page):
    return 'guest' if 'identity=guest' in page.url else 'telegram'


def command(page, kind, data, target=None):
    """A farm command through the page's own session (the same request the client sends); ``target``: a neighbour's farm."""
    return page.evaluate("""async ([api, kind, data, target, who]) => {
        const me = await (await fetch(api + '/me?identity=' + who, {headers: {'X-QW-Farm': '1'}})).json();
        const farm = me.farm || me;
        const body = {command_id: crypto.randomUUID(), kind, data, target: target || farm.id, actor: farm.id};
        const r = await fetch(api + '/commands?identity=' + who, {method: 'POST', headers: {'X-QW-Farm': '1', 'Content-Type': 'application/json'},
            body: JSON.stringify(body)});
        return [r.status, (await r.text()).slice(0, 300)];
    }""", [API, kind, data, target, identity(page)])


def farm_state(page):
    return page.evaluate("""async ([api, who]) => { const me = await (await fetch(api + '/me?identity=' + who, {headers: {'X-QW-Farm': '1'}})).json();
        return me.farm || me; }""", [API, identity(page)])


def open_farm(page, base, w, h, theme, tg):
    page.set_viewport_size({'width': w, 'height': h})
    page.evaluate("m => localStorage.setItem('qw-farm.lighting', m)", theme)
    INSET['top'] = 48 if tg else 0
    page.goto(base + '/app/farm?identity=telegram', wait_until='load')
    _settle(page, 2200)


def reload(page):
    """Reload the farm keeping the Telegram top inset of this size (an inline style that a reload drops)."""
    page.reload(wait_until='load')
    _settle(page, 2000)


def _settle(page, wait):
    page.wait_for_timeout(wait)
    close_reward(page)
    if INSET['top']:
        page.evaluate("v => document.documentElement.style.setProperty('--qw-safe-top', v + 'px')", INSET['top'])
        page.wait_for_timeout(200)


def close_reward(page):
    """The one-time reward for a new neighbour (the pack scenario makes one) opens over the farm: close it."""
    reward = page.locator('dialog.neighbor-reward-dialog[open]').get_by_role('button', name='Здорово!')
    if reward.count():
        reward.first.click()
        page.wait_for_timeout(500)


def open_tab(page, tab):
    close_reward(page)
    menu = page.locator('button[aria-label^="Меню фермы"]:visible')
    if menu.count():
        menu.first.click()
        page.wait_for_timeout(600)
    page.click(f'[data-tab={tab}]')
    page.wait_for_timeout(1000)


# ------------------------------------------------------------------------------------------------ scenarios
def scenario_main(page, tag, full):
    shot(page, 'farm', tag)
    menu = page.locator('button[aria-label^="Меню фермы"]:visible')
    if menu.count():
        menu.first.click()
        shot(page, 'farm-menu', tag)


def _solve_weave(plan):
    """Rotations (taps per cell) that weave the basket: backtracking over the cells in reading order."""
    w, h, tiles = plan['w'], plan['h'], plan['tiles']
    turn = lambda m, t: m if t == 0 else turn(((m << 1) | (m >> 3)) & 15, t - 1)
    out = [0] * (w * h)
    masks = [0] * (w * h)

    def ok(cell, m):
        x, y = cell % w, cell // w
        if (y == 0 and m & 1) or (x == w - 1 and m & 2) or (y == h - 1 and m & 4) or (x == 0 and m & 8):
            return False
        if y > 0 and bool(m & 1) != bool(masks[cell - w] & 4):
            return False
        return not (x > 0 and bool(m & 8) != bool(masks[cell - 1] & 2))

    def go(cell):
        if cell == w * h:
            return True
        for t in range(4):
            m = turn(tiles[cell], t)
            if ok(cell, m):
                masks[cell], out[cell] = m, t
                if go(cell + 1):
                    return True
        return False
    assert go(0), 'no weave'
    return out


def _canvas(page):
    return page.evaluate("(() => { const r = document.querySelector('.land-game .fg-canvas').getBoundingClientRect();"
                         " return [r.left, r.top, Math.floor(r.width), Math.floor(r.height)]; })()")


def _land_trip(page, route):
    farm = farm_state(page)
    return next(t for t in farm['trips'] if t['route'] == route and not t['guide'])


def _start(page, name):
    card = page.locator('.card', has_text=name).first
    card.scroll_into_view_if_needed()
    card.get_by_role('button', name='С мини-игрой').click()
    page.wait_for_timeout(1500)


def _clear_trips(page):
    for trip in farm_state(page).get('trips', []):
        command(page, 'abort_trip', {'trip': trip['id']})


def _leave(page):
    """«Без игры» in the game, then «Выйти» in its confirmation (the panel behind has buttons of the same name)."""
    page.locator('.land-game .fg-controls .fg-act', has_text='Без игры').click()
    page.wait_for_timeout(300)
    confirm = page.locator('.land-game .fg-confirm button', has_text='Выйти')
    if confirm.count():
        confirm.click()


def scenario_lands(page, tag, full):
    _clear_trips(page)
    reload(page)
    open_tab(page, 'expeditions')
    page.locator('h3', has_text='Работа на знакомых землях').scroll_into_view_if_needed()
    shot(page, 'lands-list', tag)
    # «Плетёнка»
    _start(page, 'Отмели с вайдой')
    shot(page, 'weave-intro', tag)
    page.get_by_role('button', name='Начать').click()
    page.wait_for_timeout(500)
    shot(page, 'weave-start', tag)
    plan = _land_trip(page, 'meadow_weaving')['game']['plan']
    taps = _solve_weave(plan)
    left, top, w, h = _canvas(page)
    band = min(110, h * .2)
    cs = int(min((w - 24) / plan['w'], (h - band - 16) / plan['h'], 104))
    gx, gy = round((w - cs * plan['w']) / 2), round(band + (h - band - cs * plan['h']) / 2)
    order = [c for c, n in enumerate(taps) for _ in range(n)]
    if full:
        order = [0, 0, 0, 0] + order                                        # four extra quarters: a lap costs points
    for i, cell in enumerate(order):
        page.mouse.click(left + gx + (cell % plan['w'] + .5) * cs, top + gy + (cell // plan['w'] + .5) * cs)
        page.wait_for_timeout(120)
        if i == len(order) // 2:
            shot(page, 'weave-mid', tag)
        if not full and i >= len(order) // 2:
            break
    if full:
        page.wait_for_timeout(2200)
        shot(page, 'weave-result', tag)
        page.get_by_role('button', name='Готово').click()
    else:
        _leave(page)
    page.wait_for_timeout(800)
    _clear_trips(page)                       # the player's own place is taken by the first work
    reload(page)
    open_tab(page, 'expeditions')
    # «Корень марены»
    _start(page, 'Склон кургана')
    shot(page, 'root-intro', tag)
    page.get_by_role('button', name='Начать').click()
    page.wait_for_timeout(400)
    shot(page, 'root-start', tag)
    plan = _land_trip(page, 'kurgan_madder')['game']['plan']
    left, top, w, h = _canvas(page)
    k = min((w - 8) / plan['w'], (h - 8) / plan['h'])
    fx, fy = round((w - plan['w'] * k) / 2), round((h - plan['h'] * k) / 2)
    beads = plan['beads']
    xy = lambda b: (left + fx + b['x'] * k, top + fy + b['y'] * k)
    leaves = [i for i in range(len(beads)) if not any(b['p'] == i for b in beads)]
    hard = plan['hard']

    def lead(leaf, unit=8, fast=False, stop=None):
        path = [leaf]
        while beads[path[-1]]['p'] >= 0:
            path.append(beads[path[-1]]['p'])
        path.reverse()
        page.mouse.move(*xy(beads[0]))
        page.mouse.down()
        for n, (a, b) in enumerate(zip(path, path[1:])):
            A, B = beads[a], beads[b]
            soft = not any((z['x'] - B['x']) ** 2 + (z['y'] - B['y']) ** 2 <= (z['r'] + 30) ** 2 for z in hard)
            parts = max(1, int((((B['x'] - A['x']) ** 2 + (B['y'] - A['y']) ** 2) ** .5) / (unit * (6 if fast else 2 if soft else 1))))
            for j in range(1, parts + 1):
                page.mouse.move(*xy(dict(x=A['x'] + (B['x'] - A['x']) * j / parts, y=A['y'] + (B['y'] - A['y']) * j / parts)))
                page.wait_for_timeout(16 if fast else 30)
            if stop and n >= stop:
                break
        page.mouse.up()

    lead(leaves[-1], stop=10)
    shot(page, 'root-mid', tag)
    if full:
        lead(leaves[0], fast=True)
        page.wait_for_timeout(200)
        shot(page, 'root-torn', tag)
        for leaf in leaves[1:]:
            lead(leaf)
        page.get_by_role('button', name='Хватит копать').click()
        page.wait_for_timeout(1500)
        shot(page, 'root-result', tag)
        page.get_by_role('button', name='Готово').click()
    else:
        _leave(page)
    page.wait_for_timeout(800)
    page.locator('h3', has_text='Работа на знакомых землях').scroll_into_view_if_needed()
    shot(page, 'lands-busy', tag)
    _clear_trips(page)


# ------------------------------------------------------------------------------------------------ «Вьюк на двоих»
GUEST = {}


def _stand_state(*args):
    subprocess.run([sys.executable, str(ROOT / 'scripts' / 'review_stand.py'), 'state', *args], check=True, cwd=ROOT)


def _guest(page):
    """The guest neighbour: a second browser context, neighbours with the dev player, both at level 34 after the three expeditions (``lands`` needs the first two)."""
    if GUEST:
        return GUEST['page']
    g = page.context.browser.new_context(viewport={'width': 390, 'height': 844}).new_page()
    g.goto(BASE + '/app', wait_until='load')
    status = g.evaluate("async () => (await fetch('/api/guest/start', {method: 'POST', credentials: 'same-origin',"
                        " headers: {'X-Guest-CSRF': '1'}})).status")
    assert status == 200, f'guest start: {status} (is the stand up with MQB_DEV_GUEST_ENABLED=1?)'
    g.goto(BASE + '/app/farm?identity=guest', wait_until='load')
    g.wait_for_timeout(2500)
    me, mate = farm_state(page), farm_state(g)
    command(page, 'request_neighbor', {}, mate['id'])
    command(g, 'accept_neighbor', {}, me['id'])
    for farm in (None, mate['id']):
        _stand_state(*(['--farm', farm] if farm else []), '--level', '34', '--trips', 'flood_meadows=1,steppe_kurgan=1,south_caravan=1',
                     '--item', 'bread=20', '--item', 'tea=20', '--coins', '50000')
    GUEST.update(page=g, id=mate['id'])
    return g


def _pack_perfect(pile):
    weight = dict(saffron=1, dishes=2, silk=2, carpet=3, spice=3, oil=4, pot=5)
    idx = {}
    for i, k in enumerate(pile):
        idx.setdefault(k, []).append(i)
    pairs = sorted((k for k, v in idx.items() for _ in range(len(v) // 2)), key=lambda k: -weight[k])[:6]
    used, moves = Counter(), []
    for slot, k in enumerate(pairs):
        for _ in range(2):
            moves.append([idx[k][used[k]], slot % 2])
            used[k] += 1
    return moves


def _pack_layout(w, h):
    """packLayout of land_games.js (JS Math.round: half up)."""
    jr = lambda v: math.floor(v + .5)
    band = jr(min(120, h * .17))
    pile = math.floor(min(52, (w - 28) / 7.3, h * .1))
    c = max(24, math.floor(min(60, (w - 28) / 5.6, (h - band - pile * 2.3 - 64) / 4.5)))
    body = jr(c * 1.6)
    spare = max(0, h - band - (c * 4.5 + 18 + 26 + pile * 2.3 + 10))
    ground = jr(band + spare * .5 + c * 4.5 + 18)
    return dict(c=c, body=body, cx=w / 2, top=ground - c * 4.25, pile=pile, px=(w - pile * 7) / 2, py=ground + 26)


def _pack_click(page, lay, left, top, bundle, col):
    page.mouse.click(left + lay['px'] + (bundle % 7 + .5) * lay['pile'], top + lay['py'] + (bundle // 7 + .5) * lay['pile'] * 1.1)
    page.wait_for_timeout(250)
    shot_now = page.wait_for_timeout
    dx = lay['body'] / 2 + lay['c'] * col + lay['c'] / 2
    return lambda: (page.mouse.click(left + lay['cx'] - dx, top + lay['top'] + lay['c'] * 1.5), shot_now(700))


def scenario_pack(page, tag, full):
    g = _guest(page)
    me = farm_state(page)
    for who in (page, g):
        _clear_trips(who)
        invite = (farm_state(who).get('expeditions') or {}).get('caravan')
        if invite:                                               # an invitation left by an earlier run, maybe to an older guest
            command(who, 'caravan_cancel', {}, invite['partner'])
    reload(page)
    open_tab(page, 'expeditions')
    card = page.locator('.card', has_text='Шафрановая стоянка').first
    card.scroll_into_view_if_needed()
    page.wait_for_timeout(1200)                                  # the neighbours list loads into the card
    card.locator('select').select_option(GUEST['id'])           # guests of earlier runs are neighbours too
    shot(page, 'pack-route', tag)
    card.get_by_role('button', name='Грузим сами').click()
    page.wait_for_timeout(1200)
    joined = command(g, 'caravan_join', {}, me['id'])
    assert joined[0] == 200, joined
    reload(page)
    open_tab(page, 'expeditions')
    page.locator('.card', has_text='Вместе с соседом').first.scroll_into_view_if_needed()
    shot(page, 'pack-card', tag)
    page.get_by_role('button', name='Твой ход у верблюда', exact=True).click()
    page.wait_for_timeout(800)
    shot(page, 'pack-intro', tag)
    page.get_by_role('button', name='Понятно').click()
    page.wait_for_timeout(300)
    trip = next(t for t in farm_state(page)['trips'] if t['route'] == 'caravan_camp')
    moves = _pack_perfect(trip['game']['plan']['pile'])
    left, top, w, h = page.evaluate("(() => { const r = document.querySelector('.land-pack .fg-canvas').getBoundingClientRect();"
                                    " return [r.left, r.top, Math.floor(r.width), Math.floor(r.height)]; })()")
    lay = _pack_layout(w, h)
    for i, (bundle, col) in enumerate(moves if full else moves[:4]):
        if i % 2 == 0:
            put = _pack_click(page, lay, left, top, bundle, col)
            if i == 0:
                shot(page, 'pack-picked', tag)
            put()
            if i == 0:
                shot(page, 'pack-waiting', tag)
        else:
            assert command(g, 'pack_move', dict(trip=trip['id'], bundle=bundle, col=col), me['id'])[0] == 200
            page.wait_for_timeout(5800)                          # the window asks the server every 5 s
            if i == 1:
                shot(page, 'pack-mate-moved', tag)
    if full:
        page.wait_for_timeout(1500)
        shot(page, 'pack-result', tag)
        page.get_by_role('button', name='Готово').click()
    else:
        page.locator('.land-pack .fg-controls .fg-act', has_text='Вернусь позже').click()
    page.wait_for_timeout(800)
    page.locator('.card', has_text='Вместе с соседом').first.scroll_into_view_if_needed()
    shot(page, 'pack-card-after', tag)
    _clear_trips(page)
    _clear_trips(g)


def main():
    global OUT, BASE
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--base', required=True)
    parser.add_argument('--out', required=True)
    parser.add_argument('--only', help='one size, e.g. 390x844')
    parser.add_argument('scenarios', nargs='+')
    args = parser.parse_args()
    OUT = Path(args.out)
    BASE = args.base
    OUT.mkdir(parents=True, exist_ok=True)
    errors = []
    with sync_playwright() as pw:
        exe = os.getenv('FARM_SHOTS_CHROMIUM')
        browser = pw.chromium.launch(headless=True, **({'executable_path': exe} if exe else {}))
        page = browser.new_context(viewport={'width': 390, 'height': 844}).new_page()
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(args.base + '/app', wait_until='load')
        page.wait_for_timeout(1500)
        login = page.get_by_role('button', name='Войти как dev-игрок')
        if login.count():
            login.first.click()
            page.wait_for_timeout(2500)
        for (w, h), tg in SIZES:
            if args.only and args.only != f'{w}x{h}':
                continue
            for theme in ('day', 'night'):
                tag = f'{w}x{h}-{theme}'
                for name in args.scenarios:
                    open_farm(page, args.base, w, h, theme, tg)
                    globals()[f'scenario_{name}'](page, tag, (w, h) in FULL)
                print(tag, 'ok', flush=True)
        browser.close()
    print('page errors:', json.dumps(errors, ensure_ascii=False))
    return 1 if errors else 0


if __name__ == '__main__':
    sys.exit(main())
