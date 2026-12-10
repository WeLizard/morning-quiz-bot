"""Frames of the farm on a running dev stand (scripts/review_stand.py or the shared 4185), for the visual check before a release.

    python tests/ui/farm_shots.py --base http://127.0.0.1:4188 --out F:/Temp/farm-shots main      # the farm screen and its menu
    python tests/ui/farm_shots.py --base http://127.0.0.1:4188 --out F:/Temp/farm-shots lands     # «Плетёнка» and «Корень марены»

Every scenario runs at the sizes of AGENTS.md (360x780 and 384x832 with the Telegram top inset of 48 px, 375x812, 390x844,
1280x800), day and night, and prints the page errors at the end.  The dev player logs in by itself.  A scenario is a function
``scenario_<name>(page, tag, full)``; ``full`` is true for the sizes where the whole flow is played.
Needs Playwright for Python and Chromium (FARM_SHOTS_CHROMIUM or the Playwright default).
"""
import argparse
import json
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

SIZES = [((360, 780), True), ((384, 832), True), ((375, 812), False), ((390, 844), False), ((1280, 800), False)]
FULL = {(390, 844), (1280, 800)}
API = '/api/farm/v1'
OUT = Path('.')


def shot(page, name, tag):
    page.wait_for_timeout(400)
    page.screenshot(path=str(OUT / f'{name}-{tag}.png'))


def command(page, kind, data):
    """A farm command through the page's own session (the same request the client sends)."""
    return page.evaluate("""async ([api, kind, data]) => {
        const me = await (await fetch(api + '/me?identity=telegram', {headers: {'X-QW-Farm': '1'}})).json();
        const farm = me.farm || me;
        const body = {command_id: crypto.randomUUID(), kind, data, target: farm.id, actor: farm.id};
        const r = await fetch(api + '/commands?identity=telegram', {method: 'POST', headers: {'X-QW-Farm': '1', 'Content-Type': 'application/json'},
            body: JSON.stringify(body)});
        return [r.status, (await r.text()).slice(0, 300)];
    }""", [API, kind, data])


def farm_state(page):
    return page.evaluate("""async api => { const me = await (await fetch(api + '/me?identity=telegram', {headers: {'X-QW-Farm': '1'}})).json();
        return me.farm || me; }""", API)


def open_farm(page, base, w, h, theme, tg):
    page.set_viewport_size({'width': w, 'height': h})
    page.evaluate("m => localStorage.setItem('qw-farm.lighting', m)", theme)
    page.goto(base + '/app/farm?identity=telegram', wait_until='load')
    page.wait_for_timeout(2200)
    if tg:
        page.evaluate("document.documentElement.style.setProperty('--qw-safe-top', '48px')")
        page.wait_for_timeout(200)


def open_tab(page, tab):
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
    page.reload(wait_until='load')
    page.wait_for_timeout(2000)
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
    page.reload(wait_until='load')
    page.wait_for_timeout(2000)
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


def main():
    global OUT
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--base', required=True)
    parser.add_argument('--out', required=True)
    parser.add_argument('--only', help='one size, e.g. 390x844')
    parser.add_argument('scenarios', nargs='+')
    args = parser.parse_args()
    OUT = Path(args.out)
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
