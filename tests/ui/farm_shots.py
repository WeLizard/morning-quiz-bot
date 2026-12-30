"""Frames of the farm on a running dev stand (scripts/review_stand.py or the shared 4185), for the visual check before a release.

    python tests/ui/farm_shots.py --base http://127.0.0.1:4188 --out F:/Temp/farm-shots main      # the farm screen, its menu and the catalogue
    python tests/ui/farm_shots.py --base http://127.0.0.1:4188 --out F:/Temp/farm-shots lands     # «Плетёнка» and «Корень марены»
    python tests/ui/farm_shots.py --base http://127.0.0.1:4188 --out F:/Temp/farm-shots pack      # «Вьюк на двоих» with a guest
    python tests/ui/farm_shots.py --base http://127.0.0.1:4188 --out F:/Temp/farm-shots split     # «Раскол» at the «Каменный карьер»
    python tests/ui/farm_shots.py --base http://127.0.0.1:4188 --out F:/Temp/farm-shots shoal     # «Сеть у косяка» at the «Морское побережье»
    python tests/ui/farm_shots.py --base http://127.0.0.1:4188 --out F:/Temp/farm-shots cones     # «Шишкобой» at the «Северная тайга»
    python tests/ui/farm_shots.py --base http://127.0.0.1:4188 --out F:/Temp/farm-shots stars     # «Звёздная карта» at the «Старая обсерватория»
    python tests/ui/farm_shots.py --base http://127.0.0.1:4190 --out F:/Temp/farm-shots santa     # New Year: who covers whom on the square, «Битва с Сантой»
    python tests/ui/farm_shots.py --base http://127.0.0.1:4190 --out F:/Temp/farm-shots festpieces  # what stands in a festival's decor, the player behind and before each (review_stand.py date ...)
    python tests/ui/farm_shots.py --base http://127.0.0.1:4188 --out F:/Temp/farm-shots sources   # «где взять» from a needed good
    python tests/ui/farm_shots.py --base http://127.0.0.1:4188 --out F:/Temp/farm-shots project   # a home project on the barn shelf and in the house
    python tests/ui/farm_shots.py --base http://127.0.0.1:4188 --out F:/Temp/farm-shots hints     # Филиныч's advice bubble and its ⚙ switch
    python tests/ui/farm_shots.py --base http://127.0.0.1:4188 --out F:/Temp/farm-shots map       # the «Дальние земли» map, a cart, a land's sheet, close-ups
    python tests/ui/farm_shots.py --base http://127.0.0.1:4188 --out F:/Temp/farm-shots mischief  # theft, pranks and the guard dog (needs guests, as ``pack``)
    python tests/ui/farm_shots.py --base http://127.0.0.1:4188 --out F:/Temp/farm-shots finds     # hidden finds: no mark, a tap on the right tree takes one; the duck and ducklings
    python tests/ui/farm_shots.py --base http://127.0.0.1:4188 --out F:/Temp/farm-shots starmap   # «Карта звездочёта»: chapters, a keepsake, the finale
    python tests/ui/farm_shots.py --base http://127.0.0.1:4188 --out F:/Temp/farm-shots rows      # the residents' stalls on «Торговые ряды»
    python tests/ui/farm_shots.py --base http://127.0.0.1:4188 --out F:/Temp/farm-shots hintwait  # the bubble waits while a panel or the menu is open
    python tests/ui/farm_shots.py --base http://127.0.0.1:4188 --out F:/Temp/farm-shots crew      # every helper hired: the crew by the barn, Дружок's kennel
    python tests/ui/farm_shots.py --base http://127.0.0.1:4190 --out F:/Temp/farm-shots landfest  # «События земель» (stand up with --date 2027-07-06)
    python tests/ui/farm_shots.py --base http://127.0.0.1:4190 --out F:/Temp/farm-shots calling   # «Призвания»: the choice, the rank, the title
    python tests/ui/farm_shots.py --base http://127.0.0.1:4188 --out F:/Temp/farm-shots goods     # «Призвания», stage 2: «Своё изделие», the storehouse, the carved frames
    python tests/ui/farm_shots.py --base http://127.0.0.1:4188 --out F:/Temp/farm-shots build     # village construction: «?», «Помочь бригаде», the open tavern
    python tests/ui/farm_shots.py --base http://127.0.0.1:4188 --out F:/Temp/farm-shots fair      # the weekend fair and the tray of the day (stand up on a Sat/Sun, --date)
    python tests/ui/farm_shots.py --base http://127.0.0.1:4188 --out F:/Temp/farm-shots village   # the square, the gate arch with walkers, a resident's step, hover names
    python tests/ui/farm_shots.py --base http://127.0.0.1:4190 --out F:/Temp/farm-shots kombinat  # «Заводская слобода»: the map, each place's sheet, «Списком»
    python tests/ui/farm_shots.py --base http://127.0.0.1:4190 --out F:/Temp/farm-shots halt      # the halt «Деревня»: the train by the clock, the sheet, the land's map
    python tests/ui/farm_shots.py --base http://127.0.0.1:4190 --out F:/Temp/farm-shots coop      # «Кооператив»: the same, and the grain dialog

``pack`` needs a second player: the review stand started with MQB_DEV_GUEST_ENABLED=1 (guests on); the scenario opens a guest
in a second browser context, makes the two farms neighbours and sets both up through ``review_stand.py state --farm``.

Every scenario runs at the sizes of AGENTS.md (360x780 and 384x832 with the Telegram top inset of 48 px, 375x812, 390x844,
1280x800), day and night, and prints the page errors at the end.  The dev player logs in by itself.  A scenario is a function
``scenario_<name>(page, tag, full)``; ``full`` is true for the sizes where the whole flow is played.
Needs Playwright for Python and a Chromium: FARM_SHOTS_CHROMIUM, else ui_check.browser finds one (the Playwright default,
Edge, Chrome, the newest cached headless shell last).
"""
import argparse
import io
import json
import math
import os
import re
import subprocess
import sys
from collections import Counter
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright
from ui_check import browser as launch_browser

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
    page.click(f'#rail [data-tab={tab}]')   # the header cards (plantations, cooperative) carry data-tab too
    page.wait_for_timeout(1000)


# ------------------------------------------------------------------------------------------------ scenarios
def _panel_button(page, text):
    b = page.locator('#panel-content button:visible', has_text=text).first
    b.scroll_into_view_if_needed()
    b.click()
    page.wait_for_timeout(1500)


def _panel_shot(page, name, tag, scroll=0):
    page.evaluate("y => { const c = document.getElementById('panel-content'); if (c) c.scrollTop = y; }", scroll)
    shot(page, name, tag)


def scenario_starmap(page, tag, full):
    """«Карта звездочёта» (§4а.9 part 4): the «Глава» badge on a plate, the resident's «Новая глава», the four chapters read one
    by one with the sheet and the keepsake, placing it on the farm, the journal, the finale with the globe and the lifted fog."""
    _stand_state('--level', '40', '--coins', '100000', '--star', 'all=0/0', '--no-star-finale', '--star', 'flood_meadows=4/0',
                 '--star', 'steppe_kurgan=4/4', '--star', 'stone_quarry=4/4', '--star', 'old_observatory=1/0', '--camps', 'flood_meadows=2:10')
    reload(page)
    open_tab(page, 'expeditions')
    plate = page.locator('.lands-plate[data-land=flood_meadows]')
    plate.evaluate("b => b.scrollIntoView({block: 'center', inline: 'center'})")
    page.wait_for_timeout(400)
    print(tag, 'starmap: badges', page.locator('.lands-plate[data-story=true]').count())
    shot(page, 'star-map', tag)
    plate.click()
    page.wait_for_timeout(900)
    page.locator('#panel-content .star-new').first.scroll_into_view_if_needed()
    shot(page, 'star-resident', tag)
    _panel_button(page, 'Новая глава')
    _panel_shot(page, 'star-chapter-1', tag)
    for _ in range(3):
        _panel_button(page, 'Дальше')
    _panel_shot(page, 'star-chapter-4', tag)
    _panel_button(page, 'Забрать лист и подарок')
    sm = farm_state(page)['star_map']
    print(tag, 'starmap: read', sm['lands']['flood_meadows'], 'keepsakes', sm['keepsakes'])
    _panel_shot(page, 'star-chapter-4-read', tag, 400)
    if page.locator('#panel-content button:visible', has_text='Поставить на ферму').count():   # the first run of the stand: not placed yet
        _panel_button(page, 'Поставить на ферму')
        page.wait_for_timeout(800)
        shot(page, 'star-place', tag)
        page.keyboard.press('Escape')
        page.wait_for_timeout(500)
    # the journal in the list of lands, then all the sheets and the finale
    _stand_state('--star', 'all=4/4', '--no-star-finale', '--build', 'ks_basket,ks_anchor')
    reload(page)
    open_tab(page, 'expeditions')
    page.locator('.lands-list').click()
    page.wait_for_timeout(900)
    page.locator('#panel-content .star-journal').first.scroll_into_view_if_needed()
    shot(page, 'star-journal', tag)
    _panel_button(page, 'Сложить карту')
    _panel_shot(page, 'star-finale', tag)
    _panel_button(page, 'Сложить карту и забрать глобус')
    print(tag, 'starmap: finale', farm_state(page)['star_map']['finale'])
    _panel_shot(page, 'star-finale-read', tag, 600)
    page.locator('.panel-close:visible').first.click()
    page.wait_for_timeout(600)
    page.evaluate("""() => { const r = document.getElementById('lands-scene');
        r.scrollLeft = 1690 / 2400 * r.scrollWidth - r.clientWidth / 2; r.scrollTop = 160 / 1800 * r.scrollHeight - r.clientHeight / 2; }""")
    page.wait_for_timeout(600)
    shot(page, 'star-beyond', tag)
    # the keepsakes on the farm and in the catalogue
    _stand_state('--build', 'ks_globe')
    reload(page)
    shot(page, 'star-farm', tag)
    if not full or page.viewport_size['width'] > 500:   # the close-ups: phone size at 3x (a desktop page at 3x times out)
        return
    objs = [o for o in farm_state(page)['objects'] if o['type'].startswith('ks_')]
    print(tag, 'starmap: on the farm', [(o['type'], o['x'], o['y']) for o in objs])
    # close-ups at 3x: each keepsake found through «Найти на ферме», the camera flies to it above the sheet
    w, h = page.viewport_size['width'], page.viewport_size['height']
    ctx = page.context.browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=3, storage_state=page.context.storage_state())
    big = ctx.new_page()
    big.goto(page.url, wait_until='load')
    _settle(big, 2200)
    for name in ('Корзина Варвары', 'Якорь с косы', 'Глобус звездочёта'):
        big.locator('#find-button').click()
        big.wait_for_timeout(800)
        card = big.locator('#panel-content .object-card', has_text=name).first
        if not card.count():
            print(tag, 'starmap: not found on the farm', name)
            continue
        card.click()
        big.wait_for_timeout(1500)
        top = big.evaluate("() => { const p = document.getElementById('panel').getBoundingClientRect(); return p.top; }")
        vis = top if 0 < top < h else h
        cw, ch = min(w, 240), min(vis - 60, 200)
        big.screenshot(path=str(OUT / f'star-close-{name.split()[0]}-{tag}.png'), clip={'x': (w - cw) / 2, 'y': max(56, vis / 2 - ch / 2 + 20), 'width': cw, 'height': ch})
        big.locator('.panel-close:visible').first.click()
        big.wait_for_timeout(500)
    ctx.close()


def _lands_look(page, x, y):
    """Scroll the far lands map so the world point (x, y) of 2400x1800 is in the middle."""
    page.evaluate("""([x, y]) => { const r = document.getElementById('lands-scene');
        r.scrollLeft = x / 2400 * r.scrollWidth - r.clientWidth / 2; r.scrollTop = y / 1800 * r.scrollHeight - r.clientHeight / 2; }""", [x, y])
    page.wait_for_timeout(600)


def scenario_landfest(page, tag, full):
    """«События земель» (§4а.9 part 5) on Иван Купала (the stand started with ``up --date 2027-07-06``): the dressing at the
    meadows' camp and the «Праздник» badge, the resident's chain step by step, the gift placed on the farm."""
    _stand_state('--level', '40', '--coins', '100000', '--camps', 'flood_meadows=2:10', '--fest', 'flood_meadows=0',
                 '--item', 'bread=300', '--item', 'honey=300', '--item', 'flax=300')
    reload(page)
    open_tab(page, 'expeditions')
    _lands_look(page, 290, 1380)
    print(tag, 'landfest: badges', page.locator('.lands-plate[data-fest=true]').count(), 'dressing', page.locator('.lands-fest:not([hidden])').count())
    shot(page, 'fest-map', tag)
    page.locator('.lands-plate[data-land=flood_meadows]').click()
    page.wait_for_timeout(900)
    page.locator('#panel-content .land-fest').first.scroll_into_view_if_needed()
    shot(page, 'fest-step-1', tag)
    _panel_button(page, 'Отдать к празднику')
    page.locator('#panel-content .land-fest').first.scroll_into_view_if_needed()
    shot(page, 'fest-step-2', tag)
    _stand_state('--fest', 'flood_meadows=2')
    reload(page)
    open_tab(page, 'expeditions')
    page.locator('.lands-plate[data-land=flood_meadows]').click()
    page.wait_for_timeout(900)
    page.locator('#panel-content .land-fest').first.scroll_into_view_if_needed()
    shot(page, 'fest-step-3', tag)
    _panel_button(page, 'Отдать к празднику')
    lf = farm_state(page)['land_fests']
    print(tag, 'landfest: after the chain', lf['now']['step'], lf['gifts'])
    page.locator('#panel-content .land-fest').first.scroll_into_view_if_needed()
    shot(page, 'fest-done', tag)
    if page.locator('#panel-content button:visible', has_text='Поставить на ферму').count():   # the first run: not placed yet
        _panel_button(page, 'Поставить на ферму')
        page.wait_for_timeout(800)
        shot(page, 'fest-place', tag)
        page.keyboard.press('Escape')
        page.wait_for_timeout(500)
    _stand_state('--build', 'lf_wreath')
    reload(page)
    shot(page, 'fest-farm', tag)
    if not full or page.viewport_size['width'] > 500:   # the close-ups: phone size at 3x
        return
    w, h = page.viewport_size['width'], page.viewport_size['height']
    ctx = page.context.browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=3, storage_state=page.context.storage_state())
    big = ctx.new_page()
    big.goto(page.url, wait_until='load')
    _settle(big, 2200)
    big.locator('#find-button').click()
    big.wait_for_timeout(800)
    card = big.locator('#panel-content .object-card', has_text='Купальский венок').first
    if card.count():
        card.click()
        big.wait_for_timeout(1500)
        top = big.evaluate("() => document.getElementById('panel').getBoundingClientRect().top")
        vis = top if 0 < top < h else h
        cw, ch = min(w, 240), min(vis - 60, 200)
        big.screenshot(path=str(OUT / f'fest-close-gift-{tag}.png'), clip={'x': (w - cw) / 2, 'y': max(56, vis / 2 - ch / 2 + 20), 'width': cw, 'height': ch})
        big.locator('.panel-close:visible').first.click()
        big.wait_for_timeout(500)
    else:
        print(tag, 'landfest: the gift is not found on the farm')
    open_tab(big, 'expeditions')
    _lands_look(big, 290, 1380)
    big.screenshot(path=str(OUT / f'fest-close-map-{tag}.png'), clip={'x': 0, 'y': h * .5, 'width': w, 'height': h * .45})   # the map's bottom edge: the camp sits low
    ctx.close()


def scenario_calling(page, tag, full):
    """«Призвания» (FARM_CALLINGS.md): the menu entry waiting at level 61, the choice of nine, the chosen path, a rank with the
    second calling to pick, the title under the farm's name."""
    _stand_state('--level', '61', '--calling', 'none')
    page.evaluate("() => Object.keys(localStorage).filter(k => k.startsWith('qw-farm.calling-hint')).forEach(k => localStorage.removeItem(k))")
    reload(page)
    page.wait_for_timeout(1200)
    print(tag, 'calling: Филиныч hint', page.get_by_text('Открылось призвание').count())
    shot(page, 'calling-hint', tag)
    menu = page.locator('button[aria-label^="Меню фермы"]:visible')
    if menu.count():
        menu.first.click()
        page.wait_for_timeout(600)
        shot(page, 'calling-menu', tag)
        page.keyboard.press('Escape')
        page.wait_for_timeout(400)
    open_tab(page, 'calling')
    page.wait_for_timeout(800)
    shot(page, 'calling-choose', tag)
    page.locator('#panel-content .calling-tile', has_text='Красильщик').first.click()
    page.wait_for_timeout(600)
    page.locator('#panel-content button', has_text='Выбрать:').first.scroll_into_view_if_needed()
    shot(page, 'calling-choose-end', tag)
    _panel_button(page, 'Выбрать: Красильщик-ткач')
    st = farm_state(page)
    print(tag, 'calling: chosen', st.get('calling'), 'title', st.get('calling_title'))
    shot(page, 'calling-chosen', tag)
    _stand_state('--calling', 'dyer:6')
    reload(page)
    open_tab(page, 'calling')
    page.wait_for_timeout(800)
    shot(page, 'calling-rank', tag)
    sec = page.locator('#panel-content .calling-tile', has_text='Селекционер').first
    sec.scroll_into_view_if_needed()
    sec.click()
    page.wait_for_timeout(600)
    _panel_button(page, 'Второе: Селекционер')
    print(tag, 'calling: second', farm_state(page)['calling']['second'])
    page.locator('#panel-content .calling-change').first.scroll_into_view_if_needed()
    shot(page, 'calling-second', tag)
    page.locator('.panel-close:visible').first.click()
    page.wait_for_timeout(600)
    shot(page, 'calling-farm', tag)
    # The title is under the farm name: in the heading on a wide screen, on the scene's sign board on a phone (crop calling-farm).
    head = page.locator('.scene-heading')
    if head.is_visible():
        box = head.bounding_box()
        page.screenshot(path=str(OUT / f'calling-close-title-{tag}.png'), clip={'x': box['x'], 'y': max(0, box['y'] - 8), 'width': min(box['width'], 520), 'height': box['height'] + 16})



def _hd(page, name, tag, k=3):
    """The farm frame again at k× pixel density from a second page with the same login (for close-ups cut from it)."""
    ctx = page.context.browser.new_context(viewport=page.viewport_size, device_scale_factor=k, storage_state=page.context.storage_state())
    try:
        p3 = ctx.new_page()
        p3.goto(page.url, wait_until='load')
        p3.wait_for_timeout(3000)
        if INSET['top']:
            p3.evaluate("v => document.documentElement.style.setProperty('--qw-safe-top', v + 'px')", INSET['top'])
            p3.wait_for_timeout(300)
        (OUT / f'{name}-hd-{tag}.png').write_bytes(p3.screenshot())
    finally:
        ctx.close()


def scenario_goods(page, tag, full):
    """«Призвания», stage 2 (FARM_CALLINGS.md): the rank-3 goods. «Своё изделие» on the calling screen of a builder with
    a second calling (mechanic), the storehouse rows with «Украсить дом» and «Смазать технику», and the farm before and
    after the carved frames go on the house (each also at 3x for the close-up)."""
    _stand_state('--level', '61', '--calling', 'builder:6,mechanic:3', '--boons', 'none',
                 '--item', 'carved_frame=2', '--item', 'machine_grease=2', '--item', 'trail_map=1')
    reload(page)
    shot(page, 'goods-farm-before', tag)
    if full:
        _hd(page, 'goods-farm-before', tag)
    open_tab(page, 'calling')
    page.wait_for_timeout(800)
    craft = page.locator('#panel-content .calling-craft').first
    print(tag, 'goods: craft rows', page.locator('#panel-content .calling-craft').count())
    if craft.count():
        craft.scroll_into_view_if_needed()
    shot(page, 'goods-calling', tag)
    page.locator('.panel-close:visible').first.click()
    page.wait_for_timeout(600)
    open_tab(page, 'inventory')
    page.wait_for_timeout(800)
    row = page.locator('#panel-content .item-row', has_text='Резной наличник').first
    row.scroll_into_view_if_needed()
    shot(page, 'goods-storehouse', tag)
    for label in ('Смазать технику', 'Украсить дом'):
        _panel_button(page, label)
    st = farm_state(page)
    print(tag, 'goods: frames', st.get('house_frames'), 'grease until', (st.get('callings') or {}).get('grease_until'))
    page.locator('.panel-close:visible').first.click()
    page.wait_for_timeout(800)
    shot(page, 'goods-farm-after', tag)
    if full:
        _hd(page, 'goods-farm-after', tag)


def _land_map(page, tag, tab, door, places, prefix):
    """A land shown as a map (решение 9): the menu card, the header card, the map, a tap on each place's plate, «Списком»."""
    menu = page.locator('button[aria-label^="Меню фермы"]:visible')
    if menu.count():
        menu.first.click()
        page.wait_for_timeout(600)
        page.locator(f'#rail [data-tab={tab}]').first.scroll_into_view_if_needed()
        shot(page, f'{prefix}-menu', tag)
        page.keyboard.press('Escape')
        page.wait_for_timeout(400)
    page.evaluate(f"() => document.getElementById('{door}')?.scrollIntoView({{inline: 'center', block: 'nearest'}})")
    shot(page, f'{prefix}-door', tag)
    open_tab(page, tab)
    page.wait_for_timeout(900)
    shot(page, f'{prefix}-map', tag)
    for place in places:
        plate = page.locator(f'.land-map-plate[data-place={place}]')
        if not plate.count() or plate.first.get_attribute('hidden') is not None:
            continue
        plate.first.evaluate('e => e.click()')   # the plate may sit under the sheet of the place before: a tap through the code
        page.wait_for_timeout(900)               # past the map's smooth pan clear of the sheet
        shot(page, f'{prefix}-{place}', tag)
    page.evaluate("() => document.querySelector('.lands-hud:not([hidden]) .lands-list')?.click()")
    page.wait_for_timeout(600)
    shot(page, f'{prefix}-list', tag)


def scenario_kombinat(page, tag, full):
    """«Заводская слобода» (FARM_KOMBINAT.md) is a map (решение 9): the menu card, the header card, the map, then a tap on each
    place's plate — the lines, the station with the city's orders, the store — and «Списком». It only looks: set the land up
    first, e.g. ``review_stand.py state --level 78 --kombinat built=canning,dairy,textile`` and start shifts from the sheets."""
    _land_map(page, tag, 'kombinat', 'kombinat-door', ('canning', 'dairy', 'textile', 'station', 'store'), 'kombinat')


def scenario_coop(page, tag, full):
    """«Кооператив» (FARM_COOPERATIVE.md) is a map (решение 9): the menu card, the header card, the map, a tap on the elevator,
    the mill, the garage and the members' sign, «Списком», the grain dialog. It only looks: set the land up first, e.g.
    ``review_stand.py state --level 60 --item wheat=400 --coop built=elevator,mill,garage --coop sacks=fine_flour:4``."""
    _land_map(page, tag, 'cooperative', 'coop-door', ('elevator', 'mill', 'garage', 'office'), 'coop')
    page.locator('.land-map-plate[data-place=elevator]').first.evaluate('e => e.click()')
    page.wait_for_timeout(900)
    grain = page.locator('#panel-content button:visible', has_text='Сдать зерно').first
    if grain.count():
        grain.click()
        page.wait_for_timeout(600)
        shot(page, 'coop-grain', tag)
        page.locator('dialog[open] button', has_text='Закрыть').first.click()
        page.wait_for_timeout(300)


def scenario_main(page, tag, full):
    shot(page, 'farm', tag)
    menu = page.locator('button[aria-label^="Меню фермы"]:visible')
    if menu.count():
        menu.first.click()
        shot(page, 'farm-menu', tag)
        reload(page)
    page.locator('#catalog-button').click()       # the catalogue «Всё»: as it opens and its decor
    page.wait_for_timeout(600)
    shot(page, 'farm-catalog', tag)
    decor = page.locator('#panel-content .catalog-sections button[data-section=decor]')
    if decor.count():
        decor.click()
        page.wait_for_timeout(600)
        shot(page, 'farm-catalog-decor', tag)


NEW_YEAR_DECOR = ('fest_ny_fir', 'fest_ny_snowman', 'fest_ny_sleigh', 'fest_ny_ball', 'fest_ny_krampus_bell', 'fest_ny_santa_sack',
                  'fest_ny_year_toy', 'fest_ny_santa_visit')


def _closeup(page, name, tag, x, y, scale, w, h):
    """The farm canvas centred on cell (x, y) at ``scale``; the page shot is cut to w×h around the middle. The page's own scene is
    caught by its next frame: the module is the one app.js loaded (same URL)."""
    page.evaluate("""async ([x, y, k]) => {
        if (!window.__qwScene) { const url = performance.getEntriesByType('resource').map(e => e.name).find(n => n.includes('/assets/scene.js'));
            const proto = (await import(url)).FarmScene.prototype, draw = proto.draw;
            await new Promise(done => { proto.draw = function (t) { window.__qwScene = this; proto.draw = draw; done(); return draw.call(this, t); };
                document.getElementById('farm-canvas').dispatchEvent(new PointerEvent('pointerleave')); setTimeout(done, 5000); }); }   // a still scene draws nothing until something changes
        const s = window.__qwScene; s.anim = null; s.scale = k; s.centerOn((x - y) * 36, (x + y) * 18); s.dirty = true;
        await new Promise(r => setTimeout(r, 900)); }""", [x, y, scale])
    size = page.viewport_size
    page.screenshot(path=str(OUT / f'{name}-{tag}.png'), clip=dict(x=max(0, size['width'] / 2 - w / 2), y=max(0, size['height'] / 2 - h / 2),
                                                                 width=min(w, size['width']), height=min(h, size['height'])))


def scenario_newyear(page, tag, full):
    """The New Year goods on the farm and in the village (stand up with --date 2026-12-31): the farm as it opens, the fence, the
    roof and the gate close, the catalogue, the collection, the plaza with the player's own things and the bullfinch."""
    if not any(o['type'] == 'fest_ny_fir' for o in farm_state(page)['objects']):
        _stand_state('--level', '30', '--festival-goods', 'all', '--build', ','.join(NEW_YEAR_DECOR))
    reload(page)
    shot(page, 'ny-farm', tag)
    farm = farm_state(page)
    at = lambda typ: next((o['x'] + o['w'] / 2, o['y'] + o['h'] / 2) for o in farm['objects'] if o['type'] == typ)
    if full:
        w, h = (620, 520) if page.viewport_size['width'] > 700 else (390, 420)
        _closeup(page, 'ny-near-house', tag, *at('house'), 2, w, h)
        _closeup(page, 'ny-near-gate', tag, 2.6, farm['size'] + .4, 2, w, h)
        _closeup(page, 'ny-near-fence', tag, farm['size'] - 2, farm['size'], 2, w, h)
        for typ in NEW_YEAR_DECOR:
            _closeup(page, f'ny-near-{typ[8:]}', tag, *at(typ), 2, 300, 260)
    page.locator('#catalog-button').click()
    page.wait_for_timeout(600)
    page.locator('#panel-content .catalog-sections button[data-section=decor]').click()
    page.wait_for_timeout(500)
    page.locator('#panel-content .catalog-cell', has_text='Снеговик').first.scroll_into_view_if_needed()
    shot(page, 'ny-catalog', tag)
    page.locator('.panel-close:visible').first.click()
    page.wait_for_timeout(500)
    open_tab(page, 'festival')
    shot(page, 'ny-fair', tag)
    page.locator('.fest-collection').scroll_into_view_if_needed()
    shot(page, 'ny-collection', tag)
    page.locator('.panel-close:visible').first.click()
    page.wait_for_timeout(500)
    open_tab(page, 'village')
    page.wait_for_timeout(1800)
    shot(page, 'ny-village', tag)
    own = page.locator('.village-fest .vf-own.is-on')   # in the flat layer or in a piece of its own (the fir, the snowman)
    for i in range(own.count()):
        own.nth(i).evaluate("n => n.scrollIntoView({block: 'center', inline: 'center'})")
        shot(page, f'ny-village-own{i}', tag)


# a walker put behind and in front of what stands on the square: name, the camera's middle, the walker's foot (world units)
DEPTH_CASES = [('fir-behind', 1000, 780, 985, 800), ('fir-front', 1000, 780, 965, 860), ('sign-behind', 1545, 900, 1540, 905),
               ('guests-behind', 1154, 1180, 1150, 1185), ('guests-front', 1154, 1180, 1165, 1232), ('stalls', 1170, 1000, 1165, 1110)]


def scenario_santa(page, tag, full):
    """Who covers whom at New Year (owner 2026-12-30; stand up in the festival or with --date 2026-12-31): the player behind and in
    front of the fir, the snowman's plate and the guests by the pond, a cloud over the stalls; then «Битва с Сантой»: the square
    before a battle and the first moves of battle 2 (a wall in front of each hero, Santa in ice)."""
    # every run starts afresh: a battle left half-way by the last theme would go on instead of the choice
    _stand_state('--level', '64', '--festival-goods', 'all', '--village', 'stalls=done', '--santa-wins', '1')
    reload(page)
    page.evaluate("localStorage.setItem('qw-farm.santa-calm', 'true')")
    _village(page)
    if full:
        page.evaluate("""() => { for (const n of document.querySelectorAll('.village-hud,.village-place,.village-townhall,.village-stage-badge')) n.style.display = 'none';
            for (const a of document.querySelectorAll('.vfx-cloud')[1].getAnimations()) { const t = a.effect.getComputedTiming(); a.pause(); a.currentTime = t.duration * 44 / 108 + t.delay; } }""")
        for name, cx, cy, px, py in DEPTH_CASES:
            r = page.evaluate("""([cx, cy, px, py]) => { const s = document.querySelector('#village-scene'), w = document.querySelector('.village-world'), p = document.querySelector('.village-player');
                p.style.transition = 'none'; p.style.left = px / 24 + '%'; p.style.top = py / 18 + '%'; p.style.zIndex = String(10 + Math.round(py / 18 * 10));
                let r = w.getBoundingClientRect(); s.scrollTo(r.width * cx / 2400 - s.clientWidth / 2, r.height * cy / 1800 - s.clientHeight / 2);
                r = w.getBoundingClientRect(); return [r.left + r.width * cx / 2400, r.top + r.height * cy / 1800]; }""", [cx, cy, px, py])
            page.wait_for_timeout(350)
            page.screenshot(path=str(OUT / f'depth-{name}-{tag}.png'), clip=dict(x=max(0, r[0] - 150), y=max(56, r[1] - 140), width=300, height=250))
    page.locator('[data-village-santa]').dispatch_event('click')
    page.locator('#santa-game-view .sb-scene svg').wait_for(timeout=12000)
    page.wait_for_timeout(500)
    shot(page, 'santa-square', tag)
    go = page.locator('#santa-game-view .sb-battle').nth(1).locator('button')
    if not go.count() or go.first.is_disabled():
        print(tag, 'santa: battle 2 is closed')
        return
    go.first.click()
    for i, move in enumerate(('Снежная стена', 'Вьюга', 'Заморозка')):
        ready = page.locator('#santa-game-view .sb-move:not([disabled])', has_text=move)
        ready.first.wait_for(timeout=12000)
        ready.first.click()
        page.wait_for_timeout(150)
        target = page.locator('#santa-game-view .sb-targets button:not([disabled])')
        if target.count():
            target.first.click()
        page.wait_for_timeout(700)
        page.locator('#santa-game-view .sb-stage-card').screenshot(path=str(OUT / f'santa-move{i}-{tag}.png'))


def _full_fund(route):
    """The answer with the village fund at its goal: «Праздник 4/4» (app.js villageStage) without paying it on the stand."""
    answer = route.fetch()
    try:
        data = answer.json()
    except ValueError:
        route.fulfill(response=answer)
        return
    fund = data.get('village') if isinstance(data, dict) else None
    if isinstance(fund, dict) and fund.get('goal'):
        fund['total'] = fund['goal']
    route.fulfill(response=answer, json=data)


def scenario_festpieces(page, tag, full):
    """Who covers whom at any festival (``review_stand.py date <a day of it>``): the player right behind and right before every
    standing thing of the decor layer and the balloons of the fund's last stage, a row each; then the square as it is."""
    page.route('**' + API + '/**', _full_fund)
    _stand_state('--level', '64', '--festival-goods', 'all', '--village', 'stalls=done')
    reload(page)
    _village(page)
    page.wait_for_timeout(800)
    page.evaluate("""() => { for (const n of document.querySelectorAll('.village-hud,.village-place,.village-townhall,.village-stage-badge,.village-air,.village-actors')) n.style.display = 'none' }""")
    fest = page.evaluate("document.documentElement.dataset.festival || 'none'")
    pieces = page.evaluate("""() => [...document.querySelectorAll('.village-piece')].filter(n => n.querySelector('path')?.getClientRects().length)
        .map(n => ({box: n.firstChild.getAttribute('viewBox').split(' ').map(Number), foot: +n.dataset.foot, z: +n.style.zIndex}))""")
    rows = []
    for p in sorted(pieces, key=lambda p: p['foot']):
        x, y, w, h = p['box']
        cx, half = x + w / 2, max(8, y + h - p['foot'])
        row = []
        for side in (-1, 1):
            py = p['foot'] + side * (half + 6)
            r = page.evaluate("""([cx, cy, px, py]) => { const s = document.querySelector('#village-scene'), w = document.querySelector('.village-world'), p = document.querySelector('.village-player');
                p.style.transition = 'none'; p.style.left = px / 24 + '%'; p.style.top = py / 18 + '%'; p.style.zIndex = String(10 + Math.round(py / 18 * 10));
                let r = w.getBoundingClientRect(); s.scrollTo(r.width * cx / 2400 - s.clientWidth / 2, r.height * cy / 1800 - s.clientHeight / 2);
                r = w.getBoundingClientRect(); return [r.left + r.width * cx / 2400, r.top + r.height * cy / 1800, r.width / 2400, +p.style.zIndex]; }""",
                              [cx, y + h / 2, cx + (0 if side > 0 else 6), py])
            assert (r[3] > p['z']) == (side > 0), f'{fest}: {p} against the player at {py}'
            page.wait_for_timeout(250)
            a, b = max(150, w * r[2] + 70), max(130, h * r[2] + 90)
            row.append(Image.open(io.BytesIO(page.screenshot(clip=dict(x=max(0, r[0] - a / 2), y=max(0, r[1] - b / 2), width=a, height=b)))))
        rows.append(row)
    width = max(sum(i.width for i in row) + 6 for row in rows)
    sheet, y = Image.new('RGB', (width, sum(row[0].height + 6 for row in rows)), 'white'), 0
    for row in rows:
        sheet.paste(row[0], (0, y))
        sheet.paste(row[1], (row[0].width + 6, y))
        y += row[0].height + 6
    sheet.save(OUT / f'pieces-{fest}-{tag}.png')
    print(tag, fest, len(rows), 'standing things')
    page.evaluate("() => { for (const n of document.querySelectorAll('.village-actors')) n.style.display = '' }")
    if full:
        shot(page, f'square-{fest}', tag)
    page.unroute('**' + API + '/**', _full_fund)


def scenario_sources(page, tag, full):
    """«Где взять»: the barn upgrade card, a needed good's dialog and the place its first button opens (2026-12-11)."""
    close_reward(page)
    page.evaluate("[...document.querySelectorAll('button')].find(b=>/Найти|Объекты/.test(b.getAttribute('aria-label')||''))?.click()")
    page.wait_for_timeout(1000)
    page.locator('button.object-card', has_text='Склад').first.click()
    page.wait_for_timeout(1200)
    chips = page.locator('#panel-content button.good')
    if not chips.count():
        print(tag, 'sources: no requirement chips on the barn')
        return
    chips.first.scroll_into_view_if_needed()
    shot(page, 'sources-chips', tag)
    chips.first.click()
    page.wait_for_timeout(600)
    shot(page, 'sources-dialog', tag)
    go = page.locator('#dialog-body .source-row button')
    if full and go.count():
        go.first.click()
        page.wait_for_timeout(1500)
        shot(page, 'sources-place', tag)


def scenario_project(page, tag, full):
    """A home project («Причал у озера»): its materials on the barn shelf and the project card in the house (2026-12-11)."""
    close_reward(page)
    state = farm_state(page)
    if not (state.get('home_projects') or {}).get('active'):
        print(tag, 'project: select', command(page, 'project_select', {'project': 'lake_pier'}))
        reload(page)
    for building, name in (('Склад', 'project-barn'), ('Дом', 'project-house')):
        page.evaluate("[...document.querySelectorAll('button')].find(b=>/Найти|Объекты/.test(b.getAttribute('aria-label')||''))?.click()")
        page.wait_for_timeout(1000)
        page.locator('button.object-card', has_text=building).first.click()
        page.wait_for_timeout(1200)
        target = page.locator('#panel-content .project-barn-shelf, #panel-content .home-projects').first
        if target.count():
            target.scroll_into_view_if_needed()
        shot(page, name, tag)


def scenario_hints(page, tag, full):
    """Филиныч's advice bubble (compost) and the ⚙ switch «Подсказки Филиныча» that hides it (2026-12-11)."""
    page.evaluate("() => { localStorage.removeItem('qw-farm.fert-hint'); localStorage.removeItem('qw-farm.hints'); }")
    reload(page)
    bubble = page.locator('#toasts .owl-hint')
    print(tag, 'hints: bubble shown', bubble.count())
    shot(page, 'hint', tag)
    if not full:
        return
    page.locator('button[aria-label*="астрой"], .qw-gear, [data-qw-gear]').first.click()
    page.wait_for_timeout(500)
    item = page.get_by_text('Подсказки Филиныча')
    shot(page, 'hint-menu', tag)
    item.first.click()
    page.wait_for_timeout(400)
    page.keyboard.press('Escape')
    page.evaluate("() => localStorage.removeItem('qw-farm.fert-hint')")
    reload(page)
    print(tag, 'hints: off', page.evaluate("localStorage.getItem('qw-farm.hints')"), 'bubble', bubble.count())
    page.evaluate("() => localStorage.removeItem('qw-farm.hints')")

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


def _start(page, name, exact=False):
    card = (page.locator('.card').filter(has=page.get_by_text(name, exact=True)) if exact else page.locator('.card', has_text=name)).first
    card.scroll_into_view_if_needed()
    card.get_by_role('button', name='С мини-игрой').click()
    page.wait_for_timeout(1500)


def _clear_trips(page):
    """Free both trip places: abort what is under way, collect what is already back (a ready trip cannot be aborted)."""
    for trip in farm_state(page).get('trips', []):
        status, body = command(page, 'abort_trip', {'trip': trip['id']})
        if status == 409 and 'trip_done' in body:
            command(page, 'collect_trip', {'trip': trip['id']})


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


# ------------------------------------------------------------------------------------------------ «Раскол»
def _split_perfect(plan):
    """Vein cuts [axis, line, t] that give every block of the order (a search: the client gets the plan, not the seed)."""
    sys.path.insert(0, str(ROOT))
    from qw_farm import land_games as lg
    units, seen = lg._vein_units(plan), set()

    def go(pieces, left):
        if lg.split_score(plan, pieces)[0] == 1000:
            return []
        key = tuple(sorted(map(tuple, pieces)))
        if left <= 0 or key in seen:
            return None
        seen.add(key)
        for x, y, w, h in pieces:
            for axis, lines, t in ((0, range(x + 1, x + w), y), (1, range(y + 1, y + h), x)):
                for line in lines:
                    nxt = [list(p) for p in pieces]
                    if lg.split_cut(plan, nxt, [axis, line, t], units) == lg.SPLIT['vein_cost']:
                        rest = go(nxt, left - 1)
                        if rest is not None:
                            return [[axis, line, t]] + rest
        return None

    return go([[0, 0, plan['w'], plan['h']]], plan['wedges'])


def _split_tap(page, plan, pieces, cut, marked=None):
    """Two taps on the cut line at the middle of its row ``t`` (the scene's layout: land_games.js splitLayout/splitRect)."""
    left, top, w, h = _canvas(page)
    band = round(min(120, h * .19))
    bh = round(min(124, max(100, h * .18)))
    board = h - bh - 10
    c = max(16, math.floor(min(66, (w - 40) / plan['w'], (board - band - 56) / plan['h'])))
    gap = max(3, c * .07)
    x0, y0 = round((w - c * plan['w']) / 2), round(band + (board - band - c * plan['h']) / 2)
    axis, line, t = cut
    px, py, pw, ph = next(p for p in pieces if (axis == 0 and p[0] < line < p[0] + p[2] and p[1] <= t < p[1] + p[3])
                          or (axis == 1 and p[1] < line < p[1] + p[3] and p[0] <= t < p[0] + p[2]))
    rx = x0 + px * c + (px + pw / 2 - plan['w'] / 2) * gap * .5 + gap / 2
    ry = y0 + py * c + (py + ph / 2 - plan['h'] / 2) * gap * .5 + gap / 2
    kx, ky = (pw * c - gap) / pw, (ph * c - gap) / ph
    at = (rx + (line - px) * kx, ry + (t - py + .5) * ky) if axis == 0 else (rx + (t - px + .5) * kx, ry + (line - py) * ky)   # mid-cell: no tie
    for k in range(2):
        page.mouse.click(left + at[0], top + at[1])
        page.wait_for_timeout(260)
        if k == 0 and marked:
            shot(page, *marked)


SPLIT_READY = []


def scenario_split(page, tag, full):
    if not SPLIT_READY:
        _stand_state('--level', '34', '--trips', 'flood_meadows=1,steppe_kurgan=1,south_caravan=1,stone_quarry=1',
                     '--item', 'bread=20', '--item', 'tea=20', '--item', 'cheese=20', '--coins', '50000')
        SPLIT_READY.append(1)
    _clear_trips(page)
    reload(page)
    open_tab(page, 'expeditions')
    page.locator('.card', has_text='Каменный карьер').first.scroll_into_view_if_needed()
    shot(page, 'quarry-expedition', tag)
    page.locator('.card', has_text='Забой карьера').first.scroll_into_view_if_needed()
    shot(page, 'quarry-lands', tag)
    _start(page, 'Раскол')
    shot(page, 'split-intro', tag)
    page.get_by_role('button', name='Начать').click()
    page.wait_for_timeout(500)
    shot(page, 'split-start', tag)
    plan = _land_trip(page, 'quarry_split')['game']['plan']
    cuts = _split_perfect(plan)
    assert cuts, 'no perfect play found'
    sys.path.insert(0, str(ROOT))
    from qw_farm import land_games as lg
    pieces = [[0, 0, plan['w'], plan['h']]]
    if full:                                                   # one cut off the veins first: two wedges and a broken plan
        units = lg._vein_units(plan)
        off = next([a, l, 0] for a, n in ((0, plan['w']), (1, plan['h'])) for l in range(1, n)
                   if any((a, l, t) not in units for t in range(plan['h'] if a == 0 else plan['w'])))
        _split_tap(page, plan, pieces, off)
        lg.split_cut(plan, pieces, off)
        shot(page, 'split-off-vein', tag)
        _leave(page)
        page.wait_for_timeout(800)
        _clear_trips(page)
        reload(page)
        open_tab(page, 'expeditions')
        _start(page, 'Раскол')
        page.get_by_role('button', name='Начать').click()
        page.wait_for_timeout(500)
        plan = _land_trip(page, 'quarry_split')['game']['plan']
        cuts, pieces = _split_perfect(plan), [[0, 0, plan['w'], plan['h']]]
    for i, cut in enumerate(cuts):
        _split_tap(page, plan, pieces, cut, ('split-marked', tag) if i == len(cuts) // 2 else None)
        lg.split_cut(plan, pieces, cut)
        if i == len(cuts) // 2:
            shot(page, 'split-mid', tag)
        if not full and i >= len(cuts) // 2:
            break
    if full:
        page.wait_for_timeout(2200)
        shot(page, 'split-result', tag)
        page.get_by_role('button', name='Готово').click()
    else:
        _leave(page)
    page.wait_for_timeout(800)
    _clear_trips(page)
    if full:                                                   # the dyeworks: the mordant note also opens the alum mordant
        if len(SPLIT_READY) < 2:
            _stand_state('--notes', 'dyeworks')
            SPLIT_READY.append(2)
        reload(page)
        open_tab(page, 'dyeworks')
        page.locator('.card', has_text='Протрава на квасцах').first.scroll_into_view_if_needed()
        shot(page, 'dyeworks-alum', tag)


# ------------------------------------------------------------------------------------------------ «Сеть у косяка»
SHOAL_READY = []


def _shoal_layout(w, h):
    """shoalLayout of land_games.js (JS Math.round: half up)."""
    jr = lambda v: math.floor(v + .5)
    band, deck = jr(min(118, h * .17)), jr(min(150, max(110, h * .19)))
    top, bottom, side = band + 6, h - deck, max(12, jr(w * .04))
    k = min((w - 2 * side) / 1000, (bottom - top) / 1000)
    return dict(k=k, x=jr((w - 1000 * k) / 2), y=jr(top + (bottom - top - 1000 * k) / 2))


def _shoal_go(page):
    """«Начать» pressed from inside the page: the moment it returns is the game's t0 (its click handler sets t0 = performance.now())."""
    return page.evaluate("(() => { const b = [...document.querySelectorAll('.land-game button')].find(b => b.textContent.trim() === 'Начать');"
                         " b.click(); return performance.now(); })()")


def _shoal_throw(page, t0, at, px, py):
    """A pointerdown on the sea at game time ``at`` ms (waited out in the page, so Python's latency does not move it); returns the real time."""
    return page.evaluate("""async ([t0, at, px, py]) => {
        const c = document.querySelector('.land-game .fg-canvas'), r = c.getBoundingClientRect();
        while (performance.now() - t0 < at) await new Promise(f => setTimeout(f, Math.max(0, Math.min(8, at - (performance.now() - t0) - 1))));
        c.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true, cancelable: true, button: 0, pointerId: 1, clientX: r.left + px, clientY: r.top + py}));
        return Math.round(performance.now() - t0); }""", [t0, at, px, py])


def _shoal_play(page, t0, plan, runs, tag, full):
    """Throw where the shoal will be when the net lands, 1.2 s into each run (or as soon as the frames let); shoot the first net."""
    sys.path.insert(0, str(ROOT))
    from qw_farm import land_games as lg
    S = lg.SHOAL
    left, top, w, h = _canvas(page)
    lay = _shoal_layout(w, h)
    start = 0
    for k, run in enumerate(plan['runs'][:runs]):
        now = page.evaluate('t0 => performance.now() - t0', t0)
        at = max(start + 1200, round(now) + 250)
        lead = at - start + S['flight_ms']
        assert lead <= run['end'], f'run {k}: the frames took too long ({at - start} ms into it)'
        x, y = (max(0, min(S['size'], v)) for v in lg.shoal_at(run, lead))
        real = _shoal_throw(page, t0, at, lay['x'] + x * lay['k'], lay['y'] + y * lay['k'])
        start = real + S['flight_ms'] + S['haul_ms']
        if k == 0:
            page.wait_for_timeout(350)
            shot(page, 'shoal-flight', tag)
            page.wait_for_timeout(700)
            shot(page, 'shoal-catch', tag)
        if k == 2 and full:
            shot(page, 'shoal-mid', tag)


def scenario_shoal(page, tag, full):
    if not SHOAL_READY:
        _stand_state('--level', '35', '--trips', 'flood_meadows=1,steppe_kurgan=1,south_caravan=1,stone_quarry=1,sea_coast=1',
                     '--item', 'bread=20', '--item', 'tea=20', '--item', 'cheese=20', '--coins', '50000')
        SHOAL_READY.append(1)
    _clear_trips(page)
    reload(page)
    open_tab(page, 'expeditions')
    page.locator('.card', has_text='Морское побережье').first.scroll_into_view_if_needed()
    shot(page, 'coast-expedition', tag)
    page.locator('.card', has_text='Рыбацкая коса').first.scroll_into_view_if_needed()
    shot(page, 'coast-lands', tag)
    _start(page, 'Рыбацкая коса')
    shot(page, 'shoal-intro', tag)
    t0 = _shoal_go(page)
    page.wait_for_timeout(500)
    shot(page, 'shoal-start', tag)
    plan = _land_trip(page, 'coast_net')['game']['plan']
    _shoal_play(page, t0, plan, len(plan['runs']) if full else 2, tag, full)
    if full:
        page.wait_for_timeout(3500)
        shot(page, 'shoal-result', tag)
        page.get_by_role('button', name='Готово').click()
    else:
        page.wait_for_timeout(2500)
        _leave(page)
    page.wait_for_timeout(800)
    _clear_trips(page)
    if full:
        reload(page)
        open_tab(page, 'production')
        shot(page, 'coast-production', tag)


# ------------------------------------------------------------------------------------------------ «Перегон»
HERD_READY = []


def _herd_layout(w, h):
    """herdLayout of land_games.js (JS Math.round: half up)."""
    jr = lambda v: math.floor(v + .5)
    band = jr(min(110, h * .16))
    top, bottom, side = band + 4, h - 6, max(16, jr(w * .045))
    k = min((w - 2 * side) / 1000, (bottom - top) / 1000)
    return dict(k=k, x=jr((w - 1000 * k) / 2), y=jr(top + (bottom - top - 1000 * k) / 2))


# The shepherd of tests/test_farm_herd_game.py, run in the page against the live herd (the overlay's read-only ``qwHerd``): the herd
# is chaotic, so a log planned ahead drifts off as soon as a screenshot delays a touch; deciding on what is there now does not.
HERD_DRIVER = """async ([until, plan, rules, lay, whistleEvery]) => {
  const root = document.querySelector('.land-game'), c = root.querySelector('.fg-canvas'), F = rules.fx, fences = rules.fences;
  const stage = (s, i) => s.pen[i] ? fences.length : fences.slice(0, -1).filter(fy => s.p[i][1] > fy * F).length;
  const sleep = ms => new Promise(f => setTimeout(f, ms));
  let last = -1, nextWhistle = whistleEvery || Infinity;
  for (;;) {
    const s = root.qwHerd && root.qwHerd();
    if (!s || s.t >= until || s.pen.every(Boolean) || !document.querySelector('.land-game')) return s && s.t;
    if (Math.floor(s.t / 100) > last) {
      last = Math.floor(s.t / 100);
      const free = s.p.map((_, i) => i).filter(i => !s.pen[i]), st = Math.min(...free.map(i => stage(s, i)));
      const pts = free.filter(i => stage(s, i) === st).map(i => [s.p[i][0] / F, s.p[i][1] / F]);
      const g = [pts.reduce((a, q) => a + q[0], 0) / pts.length, pts.reduce((a, q) => a + q[1], 0) / pts.length];
      const T = [plan.gaps[st], fences[st] + 80], dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
      const far = pts.reduce((a, q) => dist(q, g) > dist(a, g) ? q : a, pts[0]);
      let x, y;
      if (dist(far, g) > 60 + 25 * Math.sqrt(pts.length)) { const d = dist(far, g); x = far[0] + (far[0] - g[0]) / d * 70; y = far[1] + (far[1] - g[1]) / d * 70; }
      else { const d = dist(g, T) || 1; x = g[0] + (g[0] - T[0]) / d * 130; y = g[1] + (g[1] - T[1]) / d * 130; }
      x = Math.max(0, Math.min(1000, Math.round(x))); y = Math.max(0, Math.min(1000, Math.round(y)));
      const r = c.getBoundingClientRect();
      c.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true, cancelable: true, button: 0, pointerId: 1,
        clientX: r.left + lay.x + x * lay.k, clientY: r.top + lay.y + y * lay.k}));
    }
    if (s.t >= nextWhistle) {
      const b = [...root.querySelectorAll('button')].find(b => b.textContent.trim() === 'Свистнуть');
      if (b && !b.disabled) { b.click(); nextWhistle += whistleEvery; }
    }
    await sleep(15);
  }
}"""


def _herd_drive(page, plan, lay, until, whistle_every=5000):
    sys.path.insert(0, str(ROOT))
    from qw_farm import land_games as lg
    return page.evaluate(HERD_DRIVER, [until, plan, lg.HERD, lay, whistle_every])


def scenario_herd(page, tag, full):
    if not HERD_READY:
        _stand_state('--level', '36', '--trips', 'flood_meadows=1,steppe_kurgan=1,south_caravan=1,stone_quarry=1,sea_coast=1,mountain_pasture=1',
                     '--item', 'bread=20', '--item', 'tea=20', '--item', 'cheese=20', '--item', 'yak_milk=12', '--item', 'mountain_herbs=9',
                     '--item', 'salt=6', '--item', 'honey=6', '--coins', '50000', '--build', 'dairy,teahouse')
        HERD_READY.append(1)
    _clear_trips(page)
    reload(page)
    open_tab(page, 'expeditions')
    page.locator('.card', has_text='Горное пастбище').first.scroll_into_view_if_needed()
    shot(page, 'pasture-expedition', tag)
    page.locator('.card', has_text='Летовка').first.scroll_into_view_if_needed()
    shot(page, 'pasture-lands', tag)
    _start(page, 'Летовка')
    shot(page, 'herd-intro', tag)
    plan = _land_trip(page, 'pasture_drive')['game']['plan']
    left, top, w, h = _canvas(page)
    lay = _herd_layout(w, h)
    _shoal_go(page)
    _herd_drive(page, plan, lay, 600)
    shot(page, 'herd-start', tag)
    _herd_drive(page, plan, lay, 5300)
    shot(page, 'herd-whistle', tag)
    if not full:
        _leave(page)
        page.wait_for_timeout(800)
        _clear_trips(page)
        return
    _herd_drive(page, plan, lay, 16_000)
    shot(page, 'herd-mid', tag)
    _herd_drive(page, plan, lay, 60_000)
    page.locator('.land-game .fg-result button', has_text='Готово').wait_for(timeout=15_000)
    page.wait_for_timeout(400)
    shot(page, 'herd-result', tag)
    print('herd', tag, _land_trip(page, 'pasture_drive')['game'].get('penned'), 'penned')
    page.get_by_role('button', name='Готово').click()
    page.wait_for_timeout(800)
    _clear_trips(page)
    reload(page)
    for name, building, text in (('pasture-dairy', 'Сыроварня', 'Высокогорный сыр'), ('pasture-teahouse', 'Чайная', 'Горный чай')):
        reload(page)
        open_tab(page, 'production')
        page.locator('button.object-card:visible', has_text=building).first.click()
        page.wait_for_timeout(800)
        page.get_by_text(text).first.scroll_into_view_if_needed()
        page.wait_for_timeout(300)
        shot(page, name, tag)


# ------------------------------------------------------------------------------------------------ «Шишкобой»
CONES_READY = []


def _cones_layout(w, h):
    """conesLayout of land_games.js (JS Math.round: half up)."""
    k = min(w / 1040, (h - 4) / 1400)
    return dict(k=k, x=math.floor((w - 1000 * k) / 2 + .5))


# The catcher of tests/test_farm_cones_game.py, run in the page against the live cedar (the overlay's read-only ``qwCones``):
# it strikes at an extreme of the sway when the колот is up and at most one cone flies, and moves the box under the soonest cone.
CONES_DRIVER = """async ([until, rules, lay, volley]) => {
  const root = document.querySelector('.land-game'), c = root.querySelector('.fg-canvas'), F = rules.fx, R = rules;
  const sleep = ms => new Promise(f => setTimeout(f, ms));
  const landX = ([x, y, vx, vy]) => { let k = 0; while (y < R.rim * F) { k++; vy += R.g; x += vx; y += vy; } return [x / F, k]; };
  let lastAim = -1;
  for (;;) {
    const s = root.qwCones && root.qwCones();
    if (!s || s.t >= until || !document.querySelector('.land-game') || root.querySelector('.fg-result')) return s && s.t;
    if (volley && s.air.length >= 2) return s.t;
    if (Math.floor(s.t / 50) > lastAim) {
      lastAim = Math.floor(s.t / 50);
      const goals = s.air.filter(a => a[1] < R.rim * F).map(a => [...landX(a), a[4]]).sort((a, b) => a[1] - b[1]);
      let best = null;
      for (const [x, k, br] of goals) if (!br && Math.abs(x - s.box) <= R.box_speed * k + R.half_w - 10) { best = x; break; }
      if (best !== null) {
        for (const [x, , br] of goals) if (br && Math.abs(x - best) < R.half_w + 8) best += (R.half_w + 10) * (best < x ? 1 : -1);
        best = Math.max(R.box_x[0], Math.min(R.box_x[1], Math.round(best)));
        const r = c.getBoundingClientRect();
        c.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true, cancelable: true, button: 0, pointerId: 1,
          clientX: r.left + lay.x + best * lay.k, clientY: r.top + r.height * .8}));
        c.dispatchEvent(new PointerEvent('pointerup', {bubbles: true, pointerId: 1}));
      }
    }
    const next = s.ext.find(e => e[0] >= s.t), flying = s.air.filter(a => !a[4]).length;
    if (s.ready && next && next[0] - s.t <= 40 && flying <= 1) {
      const b = [...root.querySelectorAll('button')].find(b => b.textContent.trim() === 'Ударить');
      if (b && !b.disabled) b.click();
    }
    await sleep(8);
  }
}"""


def _cones_drive(page, lay, until, volley=False):
    """Play until the cedar's clock reaches ``until`` ms (or, with ``volley``, until a strike's cones are in the air)."""
    sys.path.insert(0, str(ROOT))
    from qw_farm import land_games as lg
    return page.evaluate(CONES_DRIVER, [until, lg.CONES, lay, volley])


def scenario_cones(page, tag, full):
    if not CONES_READY:
        _stand_state('--level', '38', '--trips', 'flood_meadows=1,steppe_kurgan=1,south_caravan=1,stone_quarry=1,sea_coast=1,mountain_pasture=1,north_taiga=1',
                     '--item', 'bread=20', '--item', 'tea=20', '--item', 'cheese=20', '--item', 'cedar_nuts=12', '--item', 'cloudberry=9',
                     '--item', 'resin=6', '--item', 'honey=6', '--item', 'oil=4', '--coins', '50000', '--build', 'oil_press,kitchen,soapery')
        CONES_READY.append(1)
    _clear_trips(page)
    reload(page)
    open_tab(page, 'expeditions')
    page.locator('.card', has_text='Северная тайга').first.scroll_into_view_if_needed()
    shot(page, 'taiga-expedition', tag)
    page.locator('.card', has_text='Кедровник').first.scroll_into_view_if_needed()
    shot(page, 'taiga-lands', tag)
    _start(page, 'Кедровник')
    shot(page, 'cones-intro', tag)
    left, top, w, h = _canvas(page)
    lay = _cones_layout(w, h)
    _shoal_go(page)
    shot(page, 'cones-start', tag)                                     # before the first extreme (600 ms): nothing struck yet
    _cones_drive(page, lay, 10_000, volley=True)
    page.screenshot(path=str(OUT / f'cones-volley-{tag}.png'))         # at once: the word over the колот lasts under a second
    if not full:
        _leave(page)
        page.wait_for_timeout(800)
        _clear_trips(page)
        return
    _cones_drive(page, lay, 14_000)
    shot(page, 'cones-mid', tag)
    _cones_drive(page, lay, 46_000)
    page.locator('.land-game .fg-result button', has_text='Готово').wait_for(timeout=15_000)
    page.wait_for_timeout(400)
    shot(page, 'cones-result', tag)
    print('cones', tag, _land_trip(page, 'taiga_cones')['game'].get('caught'), 'caught')
    page.get_by_role('button', name='Готово').click()
    page.wait_for_timeout(800)
    _clear_trips(page)
    for name, building, text in (('taiga-oil', 'Маслобойня', 'Кедровое масло'), ('taiga-kitchen', 'Летняя кухня', 'Морошковое варенье'),
                                 ('taiga-soapery', 'Мыловарня', 'Хвойное мыло')):
        reload(page)
        open_tab(page, 'production')
        page.locator('button.object-card:visible', has_text=building).first.click()
        page.wait_for_timeout(800)
        page.get_by_text(text, exact=True).first.scroll_into_view_if_needed()   # the recipe title, not the workshop's description
        page.wait_for_timeout(300)
        shot(page, name, tag)


# ------------------------------------------------------------------------------------------------ «Вьюк на двоих»
GUEST = {}


STARS_READY = []
# Taps a list of star ids of the current sky one by one (``gap`` ms apart), reading where each star stands now from the overlay's
# read-only ``qwStars``; waits for the next sky after a figure is done.  ``stop`` taps at most that many and returns.
STARS_DRIVER = """async ([rounds, gap, stop]) => {
  const root = document.querySelector('.land-game'), c = root.querySelector('.fg-canvas'), sleep = ms => new Promise(f => setTimeout(f, ms));
  let n = 0;
  for (const [k, taps] of rounds) {
    if (n >= stop) return n;
    for (let w = 0; w < 400; w++) { const s = root.qwStars(); if (s.found === k && !s.swapping) break; await sleep(20); }
    for (const i of taps) {
      if (n >= stop) return n;
      if (n) await sleep(gap);                // no wait after the last tap: the caller shoots at once
      const s = root.qwStars(), [x, y] = s.at[i], r = c.getBoundingClientRect();
      c.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true, cancelable: true, button: 0, pointerId: 1, clientX: r.left + x, clientY: r.top + y}));
      c.dispatchEvent(new PointerEvent('pointerup', {bubbles: true, pointerId: 1}));
      n++;
    }
  }
  return n;
}"""


def _stars_taps(plan, blot=True):
    """The pen's way through each figure (tests/test_farm_stars_game.walk); one blot on a decoy star in the second figure."""
    sys.path.insert(0, str(ROOT))
    from tests.test_farm_stars_game import walk
    out = []
    for k, r in enumerate(plan['rounds']):
        taps = walk(r)
        if blot and k == 1:
            taps = taps[:3] + [r['decoy_stars'][-1]] + taps[3:]
        out.append([k, taps])
    return out


def scenario_stars(page, tag, full):
    if not STARS_READY:
        _stand_state('--level', '39', '--trips', 'flood_meadows=1,steppe_kurgan=1,south_caravan=1,stone_quarry=1,sea_coast=1,mountain_pasture=1,north_taiga=1,old_observatory=1',
                     '--item', 'bread=20', '--item', 'tea=20', '--item', 'cheese=20', '--item', 'meteor_dust=10', '--item', 'star_sheet=6',
                     '--item', 'yarn=8', '--item', 'honey=8', '--item', 'star_yarn=4', '--coins', '50000', '--build', 'dyeworks,soapery,tailor')
        STARS_READY.append(1)
    _clear_trips(page)
    reload(page)
    open_tab(page, 'expeditions')
    page.locator('.card', has_text='Старая обсерватория').first.scroll_into_view_if_needed()
    shot(page, 'observatory-expedition', tag)
    page.locator('.card').filter(has=page.get_by_text('Купол', exact=True)).first.scroll_into_view_if_needed()   # not «…куполом» of the trip
    shot(page, 'observatory-lands', tag)
    _start(page, 'Купол', exact=True)
    shot(page, 'stars-intro', tag)
    plan = _land_trip(page, 'observatory_stars')['game']['plan']
    rounds = _stars_taps(plan)
    _shoal_go(page)
    page.wait_for_timeout(1200)
    page.screenshot(path=str(OUT / f'stars-start-{tag}.png'))
    if not full:
        _leave(page)
        page.wait_for_timeout(800)
        _clear_trips(page)
        return
    first = len(rounds[0][1])
    page.evaluate(STARS_DRIVER, [rounds, 450, first])
    page.screenshot(path=str(OUT / f'stars-done-{tag}.png'))             # at once: the figure glows while the next sky comes
    page.evaluate(STARS_DRIVER, [rounds[1:], 450, 4])
    page.screenshot(path=str(OUT / f'stars-blot-{tag}.png'))             # the blot on the decoy star, just tapped
    page.wait_for_timeout(450)                                            # the next tap after the game's tap gap
    rest = [[1, rounds[1][1][4:]], rounds[2]]
    page.evaluate(STARS_DRIVER, [rest, 450, 99])
    page.locator('.land-game .fg-result button', has_text='Готово').wait_for(timeout=15_000)
    page.wait_for_timeout(400)
    shot(page, 'stars-result', tag)
    g = _land_trip(page, 'observatory_stars')['game']
    print('stars', tag, g.get('found'), 'found', g.get('blots'), 'blots')
    page.get_by_role('button', name='Готово').click()
    page.wait_for_timeout(800)
    _clear_trips(page)
    for name, building, text in (('observatory-dyeworks', 'Красильня', 'Звёздная пряжа'), ('observatory-soapery', 'Мыловарня', 'Звёздная свеча'),
                                 ('observatory-tailor', 'Швейная мастерская', 'Небесный платок')):
        reload(page)
        open_tab(page, 'production')
        page.locator('button.object-card:visible', has_text=building).first.click()
        page.wait_for_timeout(800)
        page.get_by_text(text, exact=True).first.scroll_into_view_if_needed()
        page.wait_for_timeout(300)
        shot(page, name, tag)


def scenario_map(page, tag, full):
    """The «Экспедиции» tab as the far lands map (§4а.9): the map, the carts of the trips under way (start them on the stand
    first, e.g. scripts/dev_farm_state.py --trip-age), a land's sheet, the list; on the full sizes close-ups at 3x."""
    open_tab(page, 'expeditions')
    shot(page, 'map', tag)
    cart = page.locator('.lands-cart').first
    if cart.count():
        cart.evaluate("b => b.scrollIntoView({block: 'center', inline: 'center'})")
        page.wait_for_timeout(300)
        shot(page, 'map-cart', tag)
    page.locator('.lands-plate[data-land=steppe_kurgan]').evaluate("b => b.scrollIntoView({block: 'center', inline: 'center'})")
    page.wait_for_timeout(300)
    page.locator('.lands-plate[data-land=steppe_kurgan]').click()
    page.wait_for_timeout(700)
    shot(page, 'map-sheet', tag)
    page.locator('.panel-close:visible').first.click()
    page.wait_for_timeout(400)
    # part 2-3: a land with a met resident (its card: camp or order) and the «Большой тракт» sheet from its plate
    for land, name in (('flood_meadows', 'map-resident'), ('road', 'map-road')):
        plate = page.locator(f'.lands-plate[data-land={land}]')
        if not plate.count() or not plate.is_visible():
            continue
        plate.evaluate("b => b.scrollIntoView({block: 'center', inline: 'center'})")
        page.wait_for_timeout(300)
        plate.click()
        page.wait_for_timeout(700)
        shot(page, name, tag)
        page.locator('.panel-close:visible').first.click()
        page.wait_for_timeout(400)
    page.locator('.lands-list').click()
    page.wait_for_timeout(700)
    shot(page, 'map-list', tag)
    if not full:
        return
    # close-ups: the same page at 3x, centred on the world point (world units 2400x1800)
    w, h = page.viewport_size['width'], page.viewport_size['height']
    ctx = page.context.browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=3, storage_state=page.context.storage_state())
    big = ctx.new_page()
    big.goto(page.url, wait_until='load')
    _settle(big, 2200)
    open_tab(big, 'expeditions')
    spots = {'village': (1200, 1520), 'coast': (330, 420), 'caravan': (1995, 870), 'observatory': (1450, 300), 'kurgan': (1815, 1290),
             'tract': (1300, 1330)}
    # every camp on the map with its resident (FAR_LANDS.camps.sites, world units)
    for land, x, y in big.evaluate("[...document.querySelectorAll('.lands-camp:not([hidden])')].map(n => [n.dataset.land, parseFloat(n.style.left) * 24, parseFloat(n.style.top) * 18])"):
        spots[f'camp-{land}'] = (x + 20, y - 20)
    carts = big.evaluate("[...document.querySelectorAll('.lands-cart')].map(b => [b.dataset.land, parseFloat(b.style.left) * 24, parseFloat(b.style.top) * 18])")
    for land, x, y in carts:
        spots[f'cart-{land}'] = (x, y)
    for name, (x, y) in spots.items():
        big.evaluate("""([x, y]) => { const r = document.getElementById('lands-scene');
            r.scrollLeft = x / 2400 * r.scrollWidth - r.clientWidth / 2; r.scrollTop = y / 1800 * r.scrollHeight - r.clientHeight / 2; }""", [x, y])
        big.wait_for_timeout(500)
        box = big.evaluate("""([x, y]) => { const r = document.getElementById('lands-scene'), b = r.getBoundingClientRect();
            return [b.left + x / 2400 * r.scrollWidth - r.scrollLeft, b.top + y / 1800 * r.scrollHeight - r.scrollTop]; }""", [x, y])
        cw, ch = min(w, 260), min(h, 200)
        big.screenshot(path=str(OUT / f'map-close-{name}-{tag}.png'),
                       clip={'x': max(0, min(w - cw, box[0] - cw / 2)), 'y': max(0, min(h - ch, box[1] - ch / 2)), 'width': cw, 'height': ch})
    ctx.close()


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



def _tap_bed(page):
    """At a neighbour's the finder is hidden: tap the scene on a coarse grid until a bed's panel opens."""
    close = page.locator('#panel-head .panel-close:visible, .panel-close:visible')
    if close.count():
        close.first.click()
        page.wait_for_timeout(500)
    box = page.locator('canvas').first.bounding_box()
    for fy in (.45, .5, .4, .55, .35, .6, .3):
        for fx in (.5, .6, .4, .7, .3, .55, .45, .65, .35):
            page.mouse.click(box['x'] + box['width'] * fx, box['y'] + box['height'] * fy)
            page.wait_for_timeout(350)
            if page.locator('#panel-content', has_text='Урожай ×').count():
                return True
            if page.locator('#panel-content', has_text='В гостях').count() and page.locator('body.panel-open').count():
                page.locator('.panel-close:visible').first.click()   # a tap on a house or tree opened another sheet
                page.wait_for_timeout(300)
    return False

def scenario_mischief(page, tag, full):
    """Neighbours' mischief without consent (owner, 2026-12-12): the visit card (pranks, «Стащить мелочь»), a ripe bed with
    «Стащить пару штук», the guard dog in the team, and a prank on the own farm that one tap («Прогнать») clears."""
    g = _guest(page)
    _stand_state('--harvests', '4', '--reset-daily')
    _stand_state('--farm', GUEST['id'], '--ripe-beds', '--reset-daily', '--item', 'wheat=40')
    print(tag, 'mischief: dog', command(g, 'hire_helper', {'helper': 'watchdog'})[0])
    reload(page)
    open_tab(page, 'neighbors')
    code = GUEST['id'].replace('-', '')[:8].upper()             # earlier runs left other guests in the list: visit this one
    page.locator('.card', has_text=f'{code[:4]}-{code[4:]}').get_by_role('button', name='В гости').first.click()
    page.wait_for_timeout(2500)
    card = page.locator('#panel-content .card', has_text='Шалости').first   # the visit opens its sheet
    card.scroll_into_view_if_needed()
    shot(page, 'mischief-visit', tag)
    if page.locator('#farm-menu-button:visible').count():         # a phone: the sheet closed, «Меню» brings the visit back
        page.locator('.panel-close:visible').first.click()
        page.wait_for_timeout(500)
        page.locator('#farm-menu-button').click()
        page.wait_for_timeout(600)
        shot(page, 'mischief-menu', tag)
        page.get_by_role('button', name='У соседа:').first.click()
        page.wait_for_timeout(600)
    if not _tap_bed(page):
        print(tag, 'mischief: no ripe bed found on the canvas')
        return
    shot(page, 'mischief-bed', tag)
    if full:
        take = page.get_by_role('button', name='Стащить пару штук')
        if not take.count() or not take.first.is_enabled():
            print(tag, 'mischief: the bed has nothing to steal')
            return
        take.first.click()
        page.wait_for_timeout(1500)
        shot(page, 'mischief-stolen', tag)
        owner_log = farm_state(g)['events'][:2]
        print(tag, 'mischief: owner sees', [e['text'] for e in owner_log])
    kind = {'360x780': 'goat', '384x832': 'goose'}.get(tag.split('-')[0], 'raccoon')   # every guest gets its frames
    print(tag, 'mischief: prank', kind, command(g, 'prank', {'kind': kind}, farm_state(page)['id'])[0])
    page.evaluate("() => localStorage.removeItem('qw-farm.hints')")
    open_farm(page, BASE, *page.viewport_size.values(), page.evaluate("localStorage.getItem('qw-farm.lighting')") or 'day', bool(INSET['top']))
    page.wait_for_timeout(1500)
    shot(page, 'mischief-prank', tag)
    chase = page.get_by_role('button', name='Прогнать')
    print(tag, 'mischief: «Прогнать» shown', chase.count())
    if chase.count():
        chase.first.click()
        page.wait_for_timeout(1200)
        print(tag, 'mischief: pranks after the tap', farm_state(page)['pranks'])
    if full:
        open_tab(page, 'team')
        page.get_by_role('button', name='Помощники', exact=True).first.click()
        page.wait_for_timeout(600)
        page.locator('.card', has_text='Пёс Дружок').first.scroll_into_view_if_needed()
        shot(page, 'mischief-dog', tag)

def _find_points(page):
    """Screen points of today's hidden finds (owner 2026-12-13: nothing marks them). The page imports the scene module and
    builds the same layout from the farm as the app does on a fresh load (fit, no pan); a tree is aimed at its crown, the way
    a player taps it, the rest at the object."""
    return page.evaluate("""async ([api, who]) => {
        const {FarmScene} = await import('/app/farm/assets/scene.js?find-points');
        const me = await (await fetch(api + '/me?identity=' + who, {headers: {'X-QW-Farm': '1'}})).json(), farm = me.farm || me;
        const cv = document.getElementById('farm-canvas'), r = cv.getBoundingClientRect();
        const s = Object.create(FarmScene.prototype);
        Object.assign(s, {motion: false, time: 0, farm, w: r.width, h: r.height, pan: {x: 0, y: 0}});
        s.fit(); s.buildLayout();
        const o = s.origin();
        return s.findsToday().map(f => { const q = f.c || f.m; return {id: f.id, x: r.left + q.x * s.scale + o.x, y: r.top + q.y * s.scale + o.y}; })
            .filter(q => q.x > r.left + 8 && q.x < r.right - 8 && q.y > r.top + 60 && q.y < r.bottom - 160);
    }""", [API, identity(page)])


CREW = ['rabbit_gardener', 'mole_gardener', 'raccoon', 'shepherd', 'watchdog', 'hedgehog', 'squirrel', 'fox_picker', 'hamster_reaper',
        'cat_keeper', 'beaver_artisan', 'badger_artisan', 'lumberjack']
CREW_SPOTS = {}


def _scarves(png, k):
    """Points (CSS px) of the crew's green neckerchiefs (#6f9a64, crew_art.js TEAM) in a day frame taken at ``k`` device px per CSS px."""
    from io import BytesIO
    from PIL import Image
    img = Image.open(BytesIO(png)).convert('RGB')
    px, clusters = img.load(), []
    for y in range(0, img.size[1], 2):
        for x in range(0, img.size[0], 2):
            r, g, b = px[x, y]
            if abs(r - 111) <= 3 and abs(g - 154) <= 3 and abs(b - 100) <= 3:
                near = next((c for c in clusters if abs(c[0] - x) < 8 * k and abs(c[1] - y) < 6 * k), None)
                if near:
                    near[2].append((x, y))
                else:
                    clusters.append([x, y, [(x, y)]])
    return [(sum(q[0] for q in c[2]) / len(c[2]) / k, sum(q[1] for q in c[2]) / len(c[2]) / k) for c in clusters if 6 <= len(c[2]) <= 400]


def scenario_crew(page, tag, full):
    """The farm crew redrawn 2026-12-13 (crew_art.js) and Дружок's kennel (kennel_art.js): every helper hired on a farm one
    land step larger, the farm frame, and a close-up of each figure from a second page at 3x pixel density. The close-ups
    are found by the green neckerchiefs by day; the night frames crop the same places (the layout does not change)."""
    _stand_state('--level', '40', '--coins', '50000')
    if farm_state(page).get('size', 0) < 10:
        print(tag, 'crew: land step', command(page, 'expand', {})[0])
    hired = [command(page, 'hire_helper', {'helper': h})[0] for h in CREW]
    print(tag, 'crew: hired', sum(code == 200 for code in hired), 'now, the rest were in the team already')
    reload(page)
    shot(page, 'crew', tag)
    size, k = tag.split('-')[0], 3
    ctx = page.context.browser.new_context(viewport=page.viewport_size, device_scale_factor=k, storage_state=page.context.storage_state())
    try:
        p3 = ctx.new_page()
        p3.goto(page.url, wait_until='load')
        p3.wait_for_timeout(3000)
        if INSET['top']:
            p3.evaluate("v => document.documentElement.style.setProperty('--qw-safe-top', v + 'px')", INSET['top'])
            p3.wait_for_timeout(300)
        png = p3.screenshot()
        (OUT / f'crew-hd-{tag}.png').write_bytes(png)            # the whole frame at 3x for a look of one's own
        if tag.endswith('-day'):
            CREW_SPOTS[size] = _scarves(png, k)
        from io import BytesIO
        from PIL import Image
        img = Image.open(BytesIO(png))
        spots = CREW_SPOTS.get(size, [])
        print(tag, 'crew: figures found by their neckerchiefs', len(spots))
        for i, (x, y) in enumerate(spots):
            img.crop((int((x - 40) * k), int((y - 52) * k), int((x + 40) * k), int((y + 30) * k))).save(OUT / f'crew-closeup{i:02d}-{tag}.png')
    finally:
        ctx.close()


def _sparkles(page):
    """Screen points of the find sparkles: clusters of their golden fill (#f2c24a, painted after the night tint) on the canvas.
    The app has no debug hook for the scene, so the frame check looks for them the way a player does."""
    from io import BytesIO
    from PIL import Image
    img = Image.open(BytesIO(page.screenshot())).convert('RGB')
    k = img.size[0] / page.viewport_size['width']
    px, clusters = img.load(), []
    for y in range(0, img.size[1], 2):
        for x in range(0, img.size[0], 2):
            r, g, b = px[x, y]
            if abs(r - 242) <= 14 and abs(g - 194) <= 16 and abs(b - 74) <= 22:
                near = next((c for c in clusters if abs(c[0] - x) < 14 * k and abs(c[1] - y) < 14 * k), None)
                if near:
                    near[2].append((x, y))
                else:
                    clusters.append([x, y, [(x, y)]])
    points = [(sum(q[0] for q in c[2]) / len(c[2]) / k, sum(q[1] for q in c[2]) / len(c[2]) / k) for c in clusters if len(c[2]) >= 4]
    return [q for q in points if page.evaluate("([x, y]) => document.elementFromPoint(x, y)?.tagName === 'CANVAS'", list(q))]


def scenario_finds(page, tag, full):
    """Finds around the farm and the wild duck (owner 2026-12-12, «Утка и находки» option 1; hidden since 2026-12-13): no
    sparkle and no hint from Филиныч, a tap on today's tree or bush takes a find, the duck card in «Озеро» and its feeding,
    the ducklings after the seventh feeding."""
    _stand_state('--level', '10', '--reset-finds', '--duck', '6', '--item', 'bread=3', '--item', 'wheat=20')
    page.evaluate("() => localStorage.removeItem('qw-farm.finds-seen')")
    reload(page)
    print(tag, 'finds: hint (want 0)', page.locator('.owl-hint', has_text='находки').count())
    shot(page, 'finds-scene', tag)
    points = sorted(_find_points(page), key=lambda q: not q['id'].startswith('tree:'))   # a tree's crown first
    print(tag, 'finds: hidden spots on screen', [q['id'] for q in points])
    found = page.locator('.toast-item').filter(has_text=re.compile('Под деревом|В кустах|Среди цветов|Под камнем'))
    for q in points:
        page.mouse.click(q['x'], q['y'])
        page.wait_for_timeout(1000)
        if found.count():
            break
        close = page.locator('.panel-close:visible')
        if close.count():
            close.first.click()
            page.wait_for_timeout(300)
    print(tag, 'finds: took', (farm_state(page).get('finds') or {}).get('taken'), found.first.inner_text() if found.count() else None)
    shot(page, 'finds-taken', tag)
    open_tab(page, 'lake')
    card = page.locator('#panel-content .card', has_text='Дикая утка').first
    card.scroll_into_view_if_needed()
    shot(page, 'finds-duck', tag)
    page.locator('#panel-content button', has_text='Хлебом').first.click()
    page.wait_for_timeout(1500)
    print(tag, 'finds: duck', (farm_state(page).get('finds') or {}).get('duck'))
    card.scroll_into_view_if_needed()
    shot(page, 'finds-duck-fed', tag)
    close = page.locator('.panel-close:visible')
    if close.count():
        close.first.click()
        page.wait_for_timeout(1200)
    shot(page, 'finds-ducklings', tag)


def _drop_statue(page):
    for o in farm_state(page)['objects']:
        if o['type'] == 'owl_statue':
            command(page, 'demolish', {'object': o['id'], 'revision': o['revision']})


def scenario_dyeseeds(page, tag, full):
    """Seeds from the expeditions (owner 2026-12-17): woad shows its seeds in the strip and the card names the expedition;
    madder without seeds shows «семян 0»; the seeds lie under «Дальние края»."""
    _stand_state('--level', '45', '--expeditions', '10', '--item', 'woad_seed=3', '--item', 'madder_seed=0')
    reload(page)
    close_reward(page)
    woad = page.locator('#seed-track button.seed', has_text='Вайда').first
    woad.scroll_into_view_if_needed()
    woad.click()
    page.wait_for_timeout(500)
    print(tag, 'dyeseeds: strip', woad.inner_text().replace('\n', ' '), '| card', page.locator('#seedcard').inner_text().replace('\n', ' '))
    shot(page, 'dyeseeds-woad', tag)
    madder = page.locator('#seed-track button.seed', has_text='Марена').first
    madder.scroll_into_view_if_needed()
    madder.click()
    page.wait_for_timeout(300)
    print(tag, 'dyeseeds: madder strip', madder.inner_text().replace('\n', ' '), '| card', page.locator('#seedcard').inner_text().replace('\n', ' '))
    shot(page, 'dyeseeds-madder', tag)
    open_tab(page, 'inventory')
    page.wait_for_timeout(600)
    far = page.locator('#panel-content button', has_text='Дальние края')
    if far.count():
        far.first.click()
        page.wait_for_timeout(500)
    shot(page, 'dyeseeds-barn', tag)


def _place_near_beds(page, name, shot_name, tag):
    """Place a 1x1 catalogue decor on a free cell next to a planted bed: tap a grid over the farm and read the cell the
    placement hint names until it is such a cell. Returns the screen point, or None."""
    objs = farm_state(page)['objects']
    used = {(o['x'] + i, o['y'] + j) for o in objs for i in range(o['w']) for j in range(o['h'])}
    beds = [o for o in objs if o['type'] == 'plot' and o.get('crop')]
    want = {(b['x'] + dx, b['y'] + dy) for b in beds for dx in (-1, 0, 1) for dy in (-1, 0, 1)} - used
    page.locator('#panel-content .catalog-cell button', has_text=name).first.click()
    page.wait_for_timeout(800)
    box = page.locator('#farm-canvas').bounding_box()
    for fy in [i / 40 for i in range(14, 34)]:
        for fx in [i / 40 for i in range(6, 35)]:
            x, y = box['x'] + box['width'] * fx, box['y'] + box['height'] * fy
            if page.evaluate("([x, y]) => document.elementFromPoint(x, y)?.id", [x, y]) != 'farm-canvas':
                continue                                            # the placement panel covers part of the map
            # A second tap on the chosen cell places the piece: tap a far cell first so the chosen one always changes.
            page.mouse.click(box['x'] + box['width'] * .97, box['y'] + box['height'] * .6)
            page.mouse.click(x, y)
            page.wait_for_timeout(150)
            m = re.search(r'Клетка (\d+), (\d+)', page.locator('#placement').inner_text())
            if m and (int(m.group(1)) - 1, int(m.group(2)) - 1) in want:
                shot(page, shot_name, tag)
                page.locator('#placement button', has_text='Поставить').first.click()
                page.wait_for_timeout(1500)
                return (x, y)
    return None


def scenario_buffs(page, tag, full):
    """Decor buffs (owner 2026-12-17): the decor cards carry their buff; placing a flowerbed lights its reach and the flower
    beds in it; the placed decor's panel says the buff and how many neighbours it reaches now."""
    _stand_state('--level', '45', '--coins', '500000')
    reload(page)
    for o in farm_state(page)['objects']:
        if o['type'] == 'flowerbed':
            command(page, 'demolish', {'object': o['id'], 'revision': o['revision']})
    for o in farm_state(page)['objects']:
        if o['type'] == 'plot' and o.get('crop') and o['crop']['ready_at'] * 1000 <= page.evaluate('Date.now()'):
            command(page, 'harvest', {'object': o['id'], 'revision': o['revision']})
    print(tag, 'buffs: sow', command(page, 'plant_many', {'crop': 'sunflower', 'area': None})[0])
    reload(page)
    close_reward(page)
    page.locator('#catalog-button').click()
    page.wait_for_timeout(800)
    page.locator('#panel-content .catalog-sections button[data-section=decor]').click()
    page.wait_for_timeout(500)
    print(tag, 'buffs: card lines', page.locator('#panel-content .catalog-buff').count())
    shot(page, 'buffs-catalog', tag)
    page.fill('.catalog-search input', 'Клумба')
    page.wait_for_timeout(400)
    spot = _place_near_beds(page, 'Клумба', 'buffs-placing', tag)
    print(tag, 'buffs: placed at', spot)
    if spot:
        page.wait_for_timeout(600)
        page.keyboard.press('Escape')                 # the flowerbed repeats: leave the placement mode
        page.wait_for_timeout(500)
        page.mouse.click(*spot)
        page.wait_for_timeout(900)
        print(tag, 'buffs: panel', page.locator('#panel-content').inner_text()[:200].replace('\n', ' '))
        shot(page, 'buffs-panel', tag)


def _cell_map(page):
    """Screen point of a cell centre: tap spread points in the placement of a 1x1 decor, read the cell the hint names and
    fit the (affine) isometric projection. The placement is left with Escape; the view does not move."""
    page.locator('#catalog-button').click()
    page.wait_for_timeout(800)
    page.locator('#panel-content .catalog-sections button[data-section=decor]').click()
    page.fill('.catalog-search input', 'Клумба')
    page.wait_for_timeout(400)
    page.locator('#panel-content .catalog-cell button', has_text='Клумба').first.click()
    page.wait_for_timeout(800)
    box = page.locator('#farm-canvas').bounding_box()
    pts = []
    for fy in (.46, .54, .62, .7, .78):
        for fx in (.2, .35, .5, .65, .8):
            x, y = box['x'] + box['width'] * fx, box['y'] + box['height'] * fy
            if page.evaluate("([x, y]) => document.elementFromPoint(x, y)?.id", [x, y]) != 'farm-canvas':
                continue
            page.mouse.click(box['x'] + box['width'] * .97, box['y'] + box['height'] * .9)   # another cell first: no placing
            page.mouse.click(x, y)
            page.wait_for_timeout(150)
            m = re.search(r'Клетка (\d+), (\d+)', page.locator('#placement').inner_text())
            if m:
                pts.append((x, y, int(m.group(1)) - 1 + .5, int(m.group(2)) - 1 + .5))
    page.keyboard.press('Escape')
    page.wait_for_timeout(400)
    # least squares: cell = a*x + b*y + c for each axis, then invert the 2x2 part
    def fit(k):
        n = len(pts)
        sx = sum(p[0] for p in pts); sy = sum(p[1] for p in pts)
        sxx = sum(p[0] ** 2 for p in pts); syy = sum(p[1] ** 2 for p in pts); sxy = sum(p[0] * p[1] for p in pts)
        tx = sum(p[0] * p[k] for p in pts); ty = sum(p[1] * p[k] for p in pts); t = sum(p[k] for p in pts)
        m = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]]
        v = [tx, ty, t]
        def det(a):
            return (a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0])
                    + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]))
        d = det(m)
        return [det([[v[r] if c == i else m[r][c] for c in range(3)] for r in range(3)]) / d for i in range(3)]
    (a, b, c), (d, e, f) = fit(2), fit(3)
    k = a * e - b * d
    def point(cx, cy):
        u, v = cx + .5 - c, cy + .5 - f
        return ((e * u - b * v) / k, (-d * u + a * v) / k)
    print('  cell map from', len(pts), 'taps')
    return point


def scenario_relayout(page, tag, full):
    """«Перепланировка» (owner 2026-12-17): from «Участок» the farm goes into a draft. The mill is put half onto the coop
    (both red), the coop goes to the pocket, the mill takes the coop's place and the coop comes out onto the mill's old
    place; one save swaps them and the sown beds keep their crops."""
    _stand_state('--level', '30', '--coins', '200000')
    reload(page)
    objs = farm_state(page)['objects']
    mill = next(o for o in objs if o['type'] == 'mill')
    coop = next(o for o in objs if o['type'] == 'coop')
    if (mill['x'], coop['x']) != (3, 6):       # a previous size saved the swap: put them back
        print(tag, 'relayout: reset', command(page, 'relayout', {'moves': [
            dict(object=mill['id'], x=3, y=0, orientation=mill.get('orientation', 0)),
            dict(object=coop['id'], x=6, y=0, orientation=coop.get('orientation', 0))]})[0])
    command(page, 'plant_many', {'crop': 'wheat', 'area': None})
    reload(page)
    beds = {o['id']: o.get('crop') for o in farm_state(page)['objects'] if o['type'] == 'plot'}
    box = page.locator('#farm-canvas').bounding_box()
    page.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] * .45)
    for _ in range(3):                          # zoom out: on a phone the coop stands past the right edge
        page.mouse.wheel(0, 240)
        page.wait_for_timeout(250)
    at = _cell_map(page)
    open_tab(page, 'land')
    _panel_shot(page, 'relayout-land', tag)
    _panel_button(page, 'Перепланировка')
    shot(page, 'relayout-start', tag)
    tap = lambda x, y: (page.mouse.click(*at(x, y)), page.wait_for_timeout(350))
    tap(4, 1)
    shot(page, 'relayout-selected', tag)
    tap(5, 0)
    print(tag, 'relayout: conflict note', page.locator('#placement').inner_text().replace('\n', ' | ')[:200])
    shot(page, 'relayout-conflict', tag)
    if not full:                                # the narrow sizes show the draft; the whole swap is played on two sizes
        page.locator('#placement button', has_text='Отмена').first.click()
        page.wait_for_timeout(600)
        print(tag, 'relayout: cancelled, panel hidden', page.locator('#placement').is_hidden(),
              'mill back', next(o for o in farm_state(page)['objects'] if o['type'] == 'mill')['x'] == 3)
        shot(page, 'relayout-cancelled', tag)
        return
    tap(7, 1)
    page.locator('#placement button', has_text='В карман').first.click()
    page.wait_for_timeout(400)
    shot(page, 'relayout-pocket', tag)
    tap(5, 1)
    tap(6, 0)
    page.locator('#placement .layout-pocket button').first.click()
    page.wait_for_timeout(300)
    tap(3, 0)
    print(tag, 'relayout: ready', page.locator('#placement').inner_text().replace('\n', ' | ')[:200])
    shot(page, 'relayout-ready', tag)
    page.locator('#placement button', has_text='Сохранить').first.click()
    page.wait_for_timeout(2000)
    after = farm_state(page)['objects']
    got = {o['type']: (o['x'], o['y']) for o in after if o['type'] in ('mill', 'coop')}
    kept = beds == {o['id']: o.get('crop') for o in after if o['type'] == 'plot'}
    print(tag, 'relayout: saved', got, 'beds kept', kept, 'panel hidden', page.locator('#placement').is_hidden())
    shot(page, 'relayout-saved', tag)


def scenario_week(page, tag, full):
    """«Неделя Филиныча» (owner 2026-12-12): Филиныч offers today's gift in his corner, the card on the order board shows
    the week and the statue; the claim from the bubble pays day 2 and, on the 30th day, brings the plaque."""
    _stand_state('--level', '10', '--login-days', '29')
    _drop_statue(page)                         # the 30th day brings the plaque: the card asks to place it
    page.evaluate("() => localStorage.removeItem('qw-farm.week-hint')")
    reload(page)
    print(tag, 'week: hint', page.locator('.owl-hint', has_text='Неделя Филиныча').count())
    shot(page, 'week-hint', tag)
    open_tab(page, 'orders')
    card = page.locator('#panel-content .card.login-week').first
    card.scroll_into_view_if_needed()
    shot(page, 'week-card', tag)
    card.locator('button', has_text='Забрать подарок').click()
    page.wait_for_timeout(1500)
    print(tag, 'week: state', farm_state(page).get('login_week'))
    card = page.locator('#panel-content .card.login-week').first
    card.scroll_into_view_if_needed()
    shot(page, 'week-claimed', tag)
    journal = card.locator('.week-feathers-journal summary')   # «Золотые перья»: where the feathers came from
    if journal.count():
        journal.first.click()
        page.wait_for_timeout(300)
        card.locator('.week-feathers').scroll_into_view_if_needed()
        shot(page, 'week-feathers', tag)



def _place(page, name, type_, shot_name, tag):
    """Place a catalogue entry (the catalogue is open and searched) by tapping the farm until «Поставить» is allowed;
    returns the screen point, None when nowhere fit."""
    page.locator('#panel-content .catalog-cell button', has_text=name).first.click()
    page.wait_for_timeout(800)
    box = page.locator('#farm-canvas').bounding_box()
    for fx, fy in ((.5, .55), (.45, .6), (.55, .5), (.4, .5), (.6, .6), (.5, .45), (.35, .6), (.65, .5), (.3, .45), (.7, .65)):
        x, y = box['x'] + box['width'] * fx, box['y'] + box['height'] * fy
        page.mouse.click(x, y)
        page.wait_for_timeout(400)
        put = page.locator('#placement button', has_text='Поставить')
        if put.count() and put.first.is_enabled():
            shot(page, shot_name, tag)
            put.first.click()
            page.wait_for_timeout(1500)
            if any(o['type'] == type_ for o in farm_state(page)['objects']):
                return (x, y)
    return None


def _village(page):
    if page.locator('#village-scene').is_visible():
        return
    if page.locator('#farm-menu-button').is_visible():
        page.locator('#farm-menu-button').click()
    page.locator('#rail button[data-tab="village"]').click()
    page.wait_for_timeout(1500)


def scenario_shop(page, tag, full):
    """«Лавка Филиныча» (owner 2026-12-13): with 365 days of feathers the week card shows the shop; the top hat is bought
    through the asking dialog, the rest by command; Филиныч wears them in the hint bubble and in the village; the bought
    decor waits in the catalogue and goes on the farm for free."""
    _stand_state('--level', '10', '--login-days', '365', '--reset-shop')
    page.evaluate("d => localStorage.setItem('qw-farm.week-hint', String(d))", farm_state(page)['login_week']['day'])
    reload(page)
    open_tab(page, 'orders')
    shop = page.locator('#panel-content .card.login-week .feather-shop').first
    shop.scroll_into_view_if_needed()
    shot(page, 'shop', tag)
    shop.locator('li', has_text='Цилиндр').locator('button', has_text='Купить').click()
    page.wait_for_timeout(500)
    shot(page, 'shop-confirm', tag)
    page.locator('#dialog button', has_text='Купить за 20').click()
    page.wait_for_timeout(1500)
    print(tag, 'shop: wear', farm_state(page).get('feather_shop', {}).get('wear'))
    shop = page.locator('#panel-content .card.login-week .feather-shop').first
    shop.scroll_into_view_if_needed()
    shot(page, 'shop-bought', tag)
    for item in ('outfit_scarf', 'outfit_glasses', 'dog_statue', 'bear_statue', 'golden_peacock', 'golden_fountain'):
        command(page, 'shop_buy', {'item': item})
    reload(page)
    open_tab(page, 'orders')
    page.locator('#panel-content .card.login-week .feather-shop').first.scroll_into_view_if_needed()
    shot(page, 'shop-all', tag)
    page.evaluate("() => localStorage.removeItem('qw-farm.week-hint')")   # Филиныч's bubble again, now dressed
    reload(page)
    shot(page, 'shop-hint', tag)
    hint = page.locator('.owl-hint-face').first
    if hint.count():
        b = hint.bounding_box()
        page.screenshot(path=str(OUT / f'shop-hint-closeup-{tag}.png'), clip=dict(x=max(0, b['x'] - 8), y=max(0, b['y'] - 8), width=b['width'] + 16, height=b['height'] + 16))
    page.evaluate("d => localStorage.setItem('qw-farm.week-hint', String(d))", farm_state(page)['login_week']['day'])
    reload(page)
    page.click('#catalog-button')
    page.wait_for_timeout(800)
    page.fill('.catalog-search input', 'Золот')
    page.wait_for_timeout(600)
    shot(page, 'shop-catalog', tag)
    placed = {}
    for name, type_ in (('Золотой фонтан', 'golden_fountain'), ('Золотой павлин', 'golden_peacock'),
                        ('Статуя Пса', 'dog_statue'), ('Статуя Медведя', 'bear_statue')):
        if not page.locator('.catalog-search input').is_visible():
            page.click('#catalog-button')
            page.wait_for_timeout(800)
        page.fill('.catalog-search input', name.split()[1][:5])
        page.wait_for_timeout(600)
        placed[type_] = _place(page, name, type_, f'shop-placing-{type_}', tag)
    print(tag, 'shop: placed', placed)
    reload(page)
    shot(page, 'shop-farm', tag)
    for type_, spot in placed.items():
        if spot:
            page.screenshot(path=str(OUT / f'shop-{type_}-closeup-{tag}.png'),
                            clip=dict(x=max(0, spot[0] - 100), y=max(0, spot[1] - 150), width=200, height=200))
    _village(page)
    fil = page.locator('[data-village-npc="Филиныч"]').first
    if fil.count():
        fil.dispatch_event("click")            # he roams (never stable for a tap): the player walks up, his card opens
        page.wait_for_timeout(9000)
        shot(page, 'shop-village-card', tag)
        print(tag, 'shop: village figure dressed', page.evaluate(
            "() => document.querySelector('[data-village-npc=\"Филиныч\"] .village-walker')?.innerHTML.includes('#454a5c')"))
        # the walker's own markup (figure + bought overlays), enlarged on village grass: he roams under the badges and sheets
        page.evaluate("""() => {const w = document.querySelector('[data-village-npc="Филиныч"] .village-walker'), d = document.createElement('div');
            d.id = 'shots-filinych'; d.innerHTML = w.innerHTML; Object.assign(d.style, {position: 'fixed', left: '0', top: '0', width: '144px',
            height: '216px', background: '#c1d5a3', zIndex: 99999}); d.firstElementChild.setAttribute('width', '144');
            d.firstElementChild.setAttribute('height', '216'); document.body.append(d);}""")
        page.screenshot(path=str(OUT / f'shop-village-closeup-{tag}.png'), clip=dict(x=0, y=0, width=144, height=216))
        page.evaluate("() => document.getElementById('shots-filinych').remove()")
    shot(page, 'shop-village', tag)


def scenario_rows(page, tag, full):
    """The residents' stalls on «Торговые ряды» (owner 2026-12-13, option 1): the market sign opens the rows, every resident
    shows the good of the day, a stall lists its goods with a search; a good is bought through the count dialog."""
    _stand_state('--rows', '--reset-rows', '--level', '30', '--coins', '50000')
    reload(page)
    _village(page)
    page.locator('[data-village-place="market"]').first.dispatch_event('click')
    page.wait_for_timeout(4000)                 # the player walks to the sign, then the rows open
    shot(page, 'rows', tag)
    stalls = page.locator('#panel-content .rows-stall')
    print(tag, 'rows: stalls', stalls.count(), [t.split('\n')[0] for t in stalls.all_inner_texts()])
    stalls.first.scroll_into_view_if_needed()
    shot(page, 'rows-stalls', tag)
    page.locator('#panel-content .rows-stall[data-rows-stall="agata"] button', has_text='Открыть ряд').click()
    page.wait_for_timeout(800)
    shot(page, 'rows-agata', tag)
    print(tag, 'rows: agata goods', page.locator('#panel-content .rows-item').count())
    page.fill('#panel-content .inv-search input', 'пирог')
    page.wait_for_timeout(400)
    shot(page, 'rows-search', tag)
    page.locator('#panel-content .rows-item button', has_text='Купить').first.click()
    page.wait_for_timeout(500)
    shot(page, 'rows-confirm', tag)
    coins = farm_state(page)['coins']
    page.locator('#dialog button', has_text='×5').first.click()
    page.wait_for_timeout(1500)
    state = farm_state(page)
    left = {row[0]: row[2] for st in (state.get('rows_market') or {}).get('stalls', []) for row in st['items'] if row[2] < 10}
    print(tag, 'rows: paid', coins - state['coins'], 'left today', left)
    shot(page, 'rows-bought', tag)
    page.locator('#panel-content button', has_text='Ко всем рядам').click()
    page.wait_for_timeout(600)
    page.locator('#panel-content .rows-stall[data-rows-stall="krot"]').scroll_into_view_if_needed()
    shot(page, 'rows-krot', tag)


def _site(page, pid):
    """Centre a village site's plaque in the scrolling scene and return it."""
    plaque = page.locator(f'[data-village-site="{pid}"]').first
    plaque.evaluate("n => n.scrollIntoView({block: 'center', inline: 'center'})")
    page.wait_for_timeout(500)
    return plaque


def _plaque_closeups(page, name, tag, pids, k=3):
    """Close-ups of village plaques (with the «?» above them) from a second page at k× pixel density."""
    ctx = page.context.browser.new_context(viewport=page.viewport_size, device_scale_factor=k, storage_state=page.context.storage_state())
    try:
        p3 = ctx.new_page()
        p3.goto(page.url, wait_until='load')
        p3.wait_for_timeout(2500)
        _village(p3)
        for pid in pids:
            box = _site(p3, pid).bounding_box()
            if not box:
                continue
            x0, y0 = max(0, box['x'] - 40), max(0, box['y'] - 60)
            x1 = min(page.viewport_size['width'], box['x'] + box['width'] + 40)
            y1 = min(page.viewport_size['height'], box['y'] + box['height'] + 60)
            p3.screenshot(path=str(OUT / f'{name}-{pid}-closeup-{tag}.png'), clip=dict(x=x0, y=y0, width=x1 - x0, height=y1 - y0))
    finally:
        ctx.close()


def scenario_build(page, tag, full):
    """Village construction (owner 2026-12-13): the tavern pit frozen before the goods cap shrinks on the visit; the «?» hangs
    over a site where the crew can be helped; «Помочь бригаде» brings a share of the wood and the «?» goes away for three
    hours; an open tavern keeps its «?» while today's free action waits, and the crew at the greenhouse takes an hour off."""
    _stand_state('--village', 'stalls=done,tavern=legacy,greenhouse=soon,fairground=soon,road=soon', '--reset-help',
                 '--level', '30', '--coins', '50000')
    reload(page)
    _village(page)
    tavern = _site(page, 'tavern')
    need = next(p for p in farm_state(page)['village_build']['projects'] if p['id'] == 'tavern')['need']
    print(tag, 'build: tavern need after the cap', need, 'ask', 'qw-ask' in (tavern.get_attribute('class') or ''))
    shot(page, 'build-map', tag)
    _plaque_closeups(page, 'build-map', tag, ['tavern'])
    tavern.dispatch_event('click')
    page.wait_for_timeout(3500)                 # the player walks to the site, then the sheet opens
    shot(page, 'build-site', tag)
    helper = page.locator('#panel-content button[data-build-help="tavern"]')
    helper.scroll_into_view_if_needed()
    print(tag, 'build: help button', repr(helper.inner_text()), 'enabled', helper.is_enabled())
    _panel_shot(page, 'build-site-help', tag, page.evaluate("() => document.getElementById('panel-content').scrollTop"))
    if full:
        helper.click()
        page.wait_for_timeout(1500)
        got = next(p for p in farm_state(page)['village_build']['projects'] if p['id'] == 'tavern')['got']
        print(tag, 'build: after the help got', got)
        page.locator('#panel-content button[data-build-help="tavern"]').scroll_into_view_if_needed()
        shot(page, 'build-helped', tag)
    _stand_state('--village', 'stalls=done,tavern=done,greenhouse=working', '--reset-help')
    reload(page)
    _village(page)
    _site(page, 'greenhouse')
    shot(page, 'build-greenhouse-map', tag)
    asks = page.evaluate("() => [...document.querySelectorAll('[data-village-site].qw-ask')].map(n => n.dataset.villageSite)")
    print(tag, 'build: «?» over', asks)
    _plaque_closeups(page, 'build-open', tag, ['tavern', 'greenhouse'])
    _site(page, 'tavern').dispatch_event('click')
    page.wait_for_timeout(3500)
    shot(page, 'build-tavern', tag)
    toasts = page.locator('#panel-content [data-tavern-toast]')
    if full and toasts.count():                 # the free mug of the day, once a Moscow day: the first full size drinks it
        toasts.first.scroll_into_view_if_needed()
        shot(page, 'build-tavern-toast', tag)
        toasts.first.click()
        page.wait_for_timeout(1500)
        print(tag, 'build: tavern toast', farm_state(page)['village_build']['tavern']['toast'])


def scenario_village(page, tag, full):
    """The village after the walk audit (owner 2026-12-19): the whole square; close-ups at 3× of the gate arch (the village's own
    layer at the arch's depth) with a figure behind it and one in front, of a strolling resident stopped on a footfall (the
    waddle) and, on a computer, of the name over a place's icon under the pointer."""
    _village(page)
    shot(page, 'village', tag)
    ctx = page.context.browser.new_context(viewport=page.viewport_size, device_scale_factor=3, storage_state=page.context.storage_state())
    try:
        p3 = ctx.new_page()
        p3.goto(page.url, wait_until='load')
        p3.wait_for_timeout(2500)
        _village(p3)

        def clip(box, mx, my, name):
            vw, vh = page.viewport_size['width'], page.viewport_size['height']
            x0, y0 = max(0, box['x'] - mx), max(0, box['y'] - my)
            x1, y1 = min(vw, box['x'] + box['width'] + mx), min(vh, box['y'] + box['height'] + my)
            if x1 > x0 and y1 > y0:
                p3.screenshot(path=str(OUT / f'village-{name}-{tag}.png'), clip=dict(x=x0, y=y0, width=x1 - x0, height=y1 - y0))

        # two copies of the player at the depth the game gives a walker: behind the arch on the road and in front of it
        p3.evaluate("""() => { const w = document.querySelector('.village-world'), src = document.querySelector('.village-player');
          for (const [X, Y] of [[1190, 1462], [1222, 1506]]) { const p = src.cloneNode(true), y = Y / 18; p.classList.remove('is-walking');
            p.style.left = X / 24 + '%'; p.style.top = y + '%'; p.style.zIndex = String(10 + Math.round(y * 10)); w.append(p); }
          document.querySelector('.village-gate').scrollIntoView({block: 'center', inline: 'center'}); }""")
        p3.wait_for_timeout(600)
        clip(p3.locator('.village-arch').bounding_box(), 60, 40, 'gate')
        # a strolling resident stopped as it lands on a foot: the body leans round the feet
        got = p3.evaluate("""() => { for (const b of document.querySelectorAll('[data-resident-mode=roaming]')) {
            const w = b.querySelector('.village-walker'), anims = b.getAnimations({subtree: true}); anims.forEach(a => a.pause());
            for (let t = anims[0].currentTime, end = t + 60000; t < end; t += 20) { anims.forEach(a => a.currentTime = t);
              if (Math.abs(parseFloat(getComputedStyle(w).rotate) || 0) > 3.3) { b.scrollIntoView({block: 'center', inline: 'center'});
                return b.dataset.villageNpc; } }
            anims.forEach(a => a.play()); } return null; }""")
        if got:
            p3.wait_for_timeout(400)
            clip(p3.locator(f'[data-village-npc="{got}"]').bounding_box(), 40, 30, 'stroll')
        print(tag, 'village: stopped on a footfall', got)
        if page.viewport_size['width'] >= 1024:      # the pointer names a place's icon (owner: the market's icon showed nothing)
            icon = p3.locator('[data-village-place="market"]')
            icon.scroll_into_view_if_needed()
            icon.hover()
            p3.wait_for_timeout(400)
            name = p3.locator('.village-hover-name')
            print(tag, 'village: hover over the market icon', repr(name.inner_text()) if name.is_visible() else None)
            box = icon.bounding_box()
            clip({'x': box['x'], 'y': box['y'] - 40, 'width': box['width'], 'height': box['height'] + 40}, 90, 20, 'hover')
    finally:
        ctx.close()


def scenario_boards(page, tag, full):
    """The third tier's promises «Именная табличка на лавке» and «Имя фермы на верстовом столбе» (2026-12-23): the players' stall in
    the market rows and the verst post of the «Большой тракт», both with the farm's name, close at 3×."""
    _stand_state('--level', '34', '--village', 'stalls=done,road=done', '--honor', 'stalls,road')
    reload(page)
    ctx = page.context.browser.new_context(viewport=page.viewport_size, device_scale_factor=3, storage_state=page.context.storage_state())
    try:
        big = ctx.new_page()
        big.goto(page.url, wait_until='load')
        _settle(big, 2500)

        def near(target, name):
            target.evaluate("n => n.scrollIntoView({block: 'center', inline: 'center'})")
            big.wait_for_timeout(700)
            box, view = target.bounding_box(), page.viewport_size
            w, h = 260, 200
            x, y = box['x'] + box['width'] / 2 - w / 2, box['y'] + box['height'] / 2 - h / 2
            big.screenshot(path=str(OUT / f'boards-{name}-{tag}.png'),
                           clip=dict(x=max(0, min(view['width'] - w, x)), y=max(0, min(view['height'] - h, y)), width=w, height=h))
            print(tag, 'boards:', name, repr(target.locator('[data-name-board]').text_content()))
        _village(big)
        near(big.locator('.village-build-base [data-build="effect-stalls-honor-plate"]'), 'stall')
        reload(big)
        open_tab(big, 'expeditions')
        near(big.locator('.lands-tract'), 'post')
    finally:
        ctx.close()


def scenario_halt(page, tag, full):
    """The halt «Деревня» (FARM_KOMBINAT.md, решение 7, 2026-12-19): the village with the halt in view while the fairground
    is built; close-ups at 3× of the train at the platform, coming in, going away and gone (the one timetable of the game
    set through the animation's clock), of the fairground crew by the platform and, on a computer, of the halt's name
    under the pointer; a tap on the halt's icon before the factory land's level opens the halt's sheet, a tap on the
    platform from that level opens the land's map."""
    _stand_state('--level', '70', '--village', 'stalls=done,tavern=done,greenhouse=done,fairground=working')
    reload(page)
    _village(page)
    page.locator('[data-village-place="halt"]').evaluate("n => n.scrollIntoView({block: 'center', inline: 'center'})")
    page.wait_for_timeout(600)
    shot(page, 'halt-village', tag)
    ctx = page.context.browser.new_context(viewport=page.viewport_size, device_scale_factor=3, storage_state=page.context.storage_state())
    try:
        p3 = ctx.new_page()
        p3.goto(page.url, wait_until='load')
        p3.wait_for_timeout(2500)
        _village(p3)
        p3.locator('[data-village-place="halt"]').evaluate("n => n.scrollIntoView({block: 'center', inline: 'center'})")
        p3.wait_for_timeout(600)
        vw, vh = page.viewport_size['width'], page.viewport_size['height']
        front = p3.locator('.village-rail-front').first.bounding_box()
        mx, my = front['width'] * .9, front['height'] * .9
        area = dict(x=max(0, front['x'] - mx), y=max(0, front['y'] - my))
        area.update(width=min(vw, front['x'] + front['width'] + mx * 1.4) - area['x'], height=min(vh, front['y'] + front['height'] + my * .8) - area['y'])
        for name, sec in (('standing', 120), ('coming', 12), ('going', 285), ('gone', 400)):
            n = p3.evaluate("""s => { let n = 0; for (const t of document.querySelectorAll('.village-train'))
                for (const a of t.getAnimations()) { a.pause(); a.currentTime = s * 1000 + a.effect.getTiming().delay; n++; } return n; }""", sec)
            p3.wait_for_timeout(300)
            p3.screenshot(path=str(OUT / f'halt-train-{name}-{tag}.png'), clip=area)
            print(tag, 'halt: train', name, f'at {sec} s of the cycle, animations set', n)
        if vw >= 1024:
            icon = p3.locator('[data-village-place="halt"]')
            icon.hover()
            p3.wait_for_timeout(400)
            name = p3.locator('.village-hover-name')
            print(tag, 'halt: hover name', repr(name.inner_text()) if name.is_visible() else None)
            box = icon.bounding_box()
            p3.screenshot(path=str(OUT / f'halt-hover-{tag}.png'), clip=dict(x=max(0, box['x'] - 110), y=max(0, box['y'] - 50),
                                                                           width=box['width'] + 220, height=box['height'] + 70))
    finally:
        ctx.close()
    page.locator('[data-village-place="halt"]').dispatch_event('click')
    page.wait_for_timeout(3500)                 # the player walks to the road before the platform, then the sheet opens
    print(tag, 'halt: level 70 opens', repr(page.locator('#panel-head h2').first.inner_text()))
    shot(page, 'halt-sheet', tag)
    _stand_state('--level', '71')
    reload(page)
    _village(page)
    front = page.locator('.village-rail-front').first
    front.evaluate("n => n.scrollIntoView({block: 'center', inline: 'center'})")
    page.wait_for_timeout(600)
    box = front.bounding_box()
    page.mouse.click(box['x'] + box['width'] * .45, box['y'] + box['height'] * .55)   # the platform itself, not the icon
    page.wait_for_timeout(3500)
    print(tag, 'halt: level 71 platform opens the land map', page.locator('.land-map-plate:visible').count() > 0)
    shot(page, 'halt-kombinat', tag)

def scenario_halt_order(page, tag, full):
    """The order of the factory land on the village's train (FARM_KOMBINAT.md, «Заказ слободы в поезде», 2026-12-19): the
    wagon left with a box of the order (cheese — the crates, chintz — the rolls), the train at the halt with its flat wagon
    behind the diesel; close-ups at 3× standing at the platform and going to the city, the load in the box's colour."""
    for box in ('cheese_head_box', 'chintz_roll'):
        # the wagon left a while before this cycle's train started (0.1 of its 3-hour run), so this train carries it
        _stand_state('--level', '71', '--kombinat', f'wagon=0.1:{box}')
        reload(page)
        _village(page)
        page.locator('[data-village-place="halt"]').evaluate("n => n.scrollIntoView({block: 'center', inline: 'center'})")
        page.wait_for_timeout(600)
        made = page.evaluate("() => [...document.querySelectorAll('.village-rail')].map(n => n.dataset.train)")
        print(tag, 'halt order:', box, 'train layers', made)
        shot(page, f'halt-order-{box}', tag)
        ctx = page.context.browser.new_context(viewport=page.viewport_size, device_scale_factor=3, storage_state=page.context.storage_state())
        try:
            p3 = ctx.new_page()
            p3.goto(page.url, wait_until='load')
            p3.wait_for_timeout(2500)
            _village(p3)
            p3.locator('[data-village-place="halt"]').evaluate("n => n.scrollIntoView({block: 'center', inline: 'center'})")
            p3.wait_for_timeout(600)
            vw, vh = page.viewport_size['width'], page.viewport_size['height']
            front = p3.locator('.village-rail-front').first.bounding_box()
            mx, my = front['width'] * .9, front['height'] * .9
            area = dict(x=max(0, front['x'] - mx), y=max(0, front['y'] - my))
            area.update(width=min(vw, front['x'] + front['width'] + mx * 1.8) - area['x'], height=min(vh, front['y'] + front['height'] + my * 1.1) - area['y'])
            for name, sec in (('standing', 120), ('going', 285)):
                p3.evaluate("""s => { for (const t of document.querySelectorAll('.village-train'))
                    for (const a of t.getAnimations()) { a.pause(); a.currentTime = s * 1000 + a.effect.getTiming().delay; } }""", sec)
                p3.wait_for_timeout(300)
                p3.screenshot(path=str(OUT / f'halt-order-{box}-{name}-{tag}.png'), clip=area)
        finally:
            ctx.close()
    _stand_state('--kombinat', 'wagon=1')       # the run is over: the plain train again

def scenario_fair(page, tag, full):
    """«Ярмарка выходного дня» on the built field and the tray of the day (owner 2026-12-13): the «?» over the field, Kaya's
    contest with the judges' favourites, an entry, the board; the tavern's tray of the day with the server's conditions."""
    everything = 'stalls=done,tavern=done,greenhouse=done,fairground=done,road=done'
    _stand_state('--village', everything, '--reset-fair', '--fair-goods', '--level', '30', '--coins', '50000')
    reload(page)
    weekend = farm_state(page)['village_build']['fairground']['weekend']
    _village(page)
    field = _site(page, 'fairground')
    print(tag, 'fair: theme', weekend['theme'], 'active', weekend['active'], 'ask', 'qw-ask' in (field.get_attribute('class') or ''))
    shot(page, 'fair-map', tag)
    _plaque_closeups(page, 'fair-map', tag, ['fairground'])
    field.dispatch_event('click')
    page.wait_for_timeout(3500)
    shot(page, 'fair-contest', tag)
    contest = page.locator('#panel-content [data-fair-contest]')
    contest.scroll_into_view_if_needed()
    _panel_shot(page, 'fair-contest-card', tag, page.evaluate("() => document.getElementById('panel-content').scrollTop"))
    enter = page.locator('#panel-content button', has_text='Выставить на конкурс')
    if full and enter.count() and enter.is_enabled():
        enter.click()
        page.wait_for_timeout(1500)
        print(tag, 'fair: entry', farm_state(page)['village_build']['fairground']['weekend']['entry'])
        page.locator('#panel-content [data-fair-contest]').scroll_into_view_if_needed()
        shot(page, 'fair-entered', tag)
    page.locator('#panel-content [data-fair-board]').scroll_into_view_if_needed()
    shot(page, 'fair-board', tag)
    if full:                                    # «К баллисте Пуха» opens the game, Back returns to the field
        page.locator('#panel-content button', has_text='К баллисте Пуха').click()
        page.wait_for_timeout(1500)
        print(tag, 'fair: ballista open', page.evaluate("() => document.body.classList.contains('ballista-game-open')"))
        shot(page, 'fair-ballista', tag)
        page.evaluate("() => window.history.back()")
        page.wait_for_timeout(1200)
        if page.evaluate("() => document.body.classList.contains('ballista-game-open')"):
            page.keyboard.press('Escape')
            page.wait_for_timeout(800)
        print(tag, 'fair: ballista closed', not page.evaluate("() => document.body.classList.contains('ballista-game-open')"))
    close = page.locator('#panel-head .panel-close:visible')
    if close.count():
        close.first.click()
        page.wait_for_timeout(600)
    _village(page)
    _site(page, 'tavern').dispatch_event('click')
    page.wait_for_timeout(3500)
    tray = page.locator('#panel-content .tavern-rules').last
    tray.scroll_into_view_if_needed()
    puzzle = farm_state(page)['village_build']['tavern']['puzzle']
    print(tag, 'tray:', puzzle['dishes'], puzzle['rules'])
    shot(page, 'fair-tray', tag)
    page.locator('#panel-content [data-tavern-serve]').scroll_into_view_if_needed()
    shot(page, 'fair-tray-board', tag)


def scenario_hintwait(page, tag, full):
    """Филиныч's bubble waits while a panel or the farm menu is open (owner 2026-12-13): the week's gift bubble shows, hides
    under the open menu and the village sheet, keeps its time while hidden (15 s, longer than its 12 s) and comes back."""
    _stand_state('--level', '10', '--login-days', '5', '--rows')
    page.evaluate("() => localStorage.removeItem('qw-farm.week-hint')")
    reload(page)
    bubble = page.locator('.owl-hint', has_text='Неделя Филиныча')
    seen = lambda: bubble.count()
    report = [('shown', seen())]
    shot(page, 'wait-shown', tag)
    menu = page.locator('#farm-menu-button')
    if menu.is_visible():
        menu.click()
        page.wait_for_timeout(600)
        report.append(('menu', seen()))
        shot(page, 'wait-menu', tag)
        page.wait_for_timeout(15000)               # longer than the bubble's own 12 s
        page.locator('.farm-menu-close').first.click()
        page.wait_for_timeout(600)
        report.append(('menu closed after 15 s', seen()))
        shot(page, 'wait-back', tag)
    _village(page)
    page.locator('[data-village-place="market"]').first.dispatch_event('click')
    page.wait_for_timeout(4000)
    report.append(('village sheet', seen()))
    shot(page, 'wait-village', tag)
    page.locator('#panel-head .panel-close, .panel-close').first.click()
    page.wait_for_timeout(800)
    report.append(('village sheet closed', seen()))
    shot(page, 'wait-village-closed', tag)
    print(tag, 'hintwait:', report)


def scenario_statue(page, tag, full):
    """Филиныч's statue (owner 2026-12-12): at 100 days the catalogue offers it free in its bronze look, the player
    places it by hand, then the same statue as a stone plaque, bronze, silver and gold, with a close-up of each."""
    _stand_state('--level', '10', '--login-days', '100')
    _drop_statue(page)                         # every size starts without the statue: the whole player path again
    page.evaluate("d => localStorage.setItem('qw-farm.week-hint', String(d))", farm_state(page)['login_week']['day'])   # today's bubble seen
    reload(page)
    page.click('#catalog-button')
    page.wait_for_timeout(800)
    page.fill('.catalog-search input', 'Филин')
    page.wait_for_timeout(600)
    shot(page, 'statue-catalog', tag)
    spot = _place(page, 'Статуя Филиныча', 'owl_statue', 'statue-placing', tag)
    print(tag, 'statue: placed at', spot, '; placement open:', page.locator('#placement:not([hidden])').count())
    assert spot, 'the statue was not placed'
    for days, tier in ((30, 'plaque'), (100, 'bronze'), (200, 'silver'), (365, 'gold')):
        _stand_state('--login-days', str(days))
        reload(page)
        shot(page, f'statue-{tier}', tag)
        page.wait_for_timeout(200)
        page.screenshot(path=str(OUT / f'statue-{tier}-closeup-{tag}.png'),
                        clip=dict(x=max(0, spot[0] - 90), y=max(0, spot[1] - 150), width=180, height=200))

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
        browser = launch_browser(pw, 'FARM_SHOTS_CHROMIUM')
        if browser is None:
            sys.exit('farm_shots: no Chromium starts (set FARM_SHOTS_CHROMIUM or install a Playwright browser)')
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
