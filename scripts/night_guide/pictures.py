"""Pictures of the guide «Как играть» → web/mini_client/guide/*.webp.

    py -3 scripts/night_guide/pictures.py [chapter ...]

Needs Playwright with Edge and the network (the art pack is read from the running site). Take them anew when the screens change.
The numbers on a picture are the numbers of the lines beside it (CHAPTERS in web/mini_client/night-guide.js).
"""
import io
import sys

from PIL import Image
from playwright.sync_api import sync_playwright

import scene
from scene import ROOT, act, board, party, start, tab

OUT = ROOT / 'web' / 'mini_client' / 'guide'
WIDTH, HEIGHT = 390, 470       # a piece of the screen, not the whole of it: the letters stay readable on a phone
# A ring around each thing and its number at the corner where the number hides the least: words first of all, then other buttons and numbers.
MARKS = '''marks => {
  const SIZE = 32, busy = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const seen = (node, box) => { const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2); return top && (node.contains(top) || top.contains(node)); };
  while (walk.nextNode()) { const range = document.createRange(); range.selectNodeContents(walk.currentNode);
    if (walk.currentNode.data.trim()) for (const box of range.getClientRects()) if (seen(walk.currentNode, box)) busy.push([box, 3]); }
  for (const node of document.querySelectorAll('button, input, textarea')) { const box = node.getBoundingClientRect(); if (seen(node, box)) busy.push([box, 1]); }
  const over = (x, y, box) => Math.max(0, Math.min(x + SIZE, box.x + box.width) - Math.max(x, box.x)) * Math.max(0, Math.min(y + SIZE, box.y + box.height) - Math.max(y, box.y));
  for (const [number, box] of marks) {
    const own = other => other.x >= box.x - 1 && other.y >= box.y - 1 && other.x + other.width <= box.x + box.width + 1 && other.y + other.height <= box.y + box.height + 1;
    const ring = document.createElement('div'), dot = document.createElement('div'), right = box.x + box.width, under = box.y + box.height;
    const [x, y] = [[right - 18, box.y - 20], [right + 8, box.y + box.height / 2 - 16], [right - 18, under - 12], [box.x - 14, under - 12], [box.x - 14, box.y - 20]]
      .map(([x, y]) => [Math.max(4, Math.min(x, innerWidth - SIZE - 4)), Math.max(4, Math.min(y, innerHeight - SIZE - 4))])
      .map(([x, y]) => [x, y, busy.reduce((sum, [other, weight]) => sum + (weight < 3 && own(other) ? 0 : weight * over(x, y, other)), 0)]).reduce((best, next) => next[2] < best[2] ? next : best);
    busy.push([{x: x - 8, y: y - 8, width: SIZE + 16, height: SIZE + 16}, 3]);
    ring.style.cssText = `position:absolute;z-index:90;left:${box.x - 5}px;top:${box.y + scrollY - 5}px;width:${box.width + 10}px;height:${box.height + 10}px;border:3px solid #ffcf6b;border-radius:16px;box-shadow:0 0 18px rgb(255 200 90/.55);pointer-events:none`;
    dot.textContent = number;
    dot.style.cssText = `position:absolute;z-index:91;left:${x}px;top:${y + scrollY}px;width:${SIZE}px;height:${SIZE}px;border-radius:50%;display:grid;place-items:center;background:#ffcf6b;color:#1a1206;font:800 17px/1 system-ui;box-shadow:0 2px 8px rgb(0 0 0/.6)`;
    document.body.append(ring, dot); } }'''
AIR = 16       # px between a marked thing and the dock: the ring and its light
# How far the things of the page that are marked go under the dock: their rings would lie over its buttons.
UNDER_DOCK = '''nodes => { const dock = document.querySelector('.nc-dock'); if (!dock) return 0;
  return Math.max(0, ...nodes.filter(node => node && !dock.contains(node) && !node.closest('.nc-sheet')).map(node => node.getBoundingClientRect().bottom - dock.getBoundingClientRect().top)); }'''


def shoot(page, name, marks, top):
    """``marks`` — (number, locator); ``top`` — the locator the picture begins with, or a number of pixels.
    The picture grows until every marked thing of the page stands whole above the dock."""
    page.add_style_tag(content='*{animation:none!important;transition:none!important;scrollbar-width:none!important}')
    if not isinstance(top, (int, float)):
        top.evaluate('node => scrollTo(0, node.getBoundingClientRect().top + scrollY - 128)')
    else:
        page.evaluate('y => scrollTo(0, y)', top)
    page.wait_for_timeout(500)
    nodes = [place.first.element_handle() for _, place in marks]
    under = page.evaluate(UNDER_DOCK, nodes)
    if under > 0:
        page.set_viewport_size({'width': WIDTH, 'height': page.viewport_size['height'] + round(under) + AIR})
        page.wait_for_timeout(400)
        assert page.evaluate(UNDER_DOCK, nodes) <= 0, f'{name}: a ring lies over the dock'
    page.evaluate(MARKS, [[number, place.first.bounding_box()] for number, place in marks])
    image = Image.open(io.BytesIO(page.screenshot(clip={'x': 0, 'y': 0, 'width': WIDTH, 'height': page.viewport_size['height']}))).convert('RGB')
    OUT.mkdir(exist_ok=True)
    image.save(OUT / f'{name}.webp', quality=84, method=6)
    print(name, image.size, (OUT / f'{name}.webp').stat().st_size // 1024, 'KB', page.errors or '')
    page.context.close()


def card(page, title):
    return page.locator('.nc-card', has=page.get_by_text(title, exact=True)).first


def company(browser):
    page = start(browser, scene.lobby(), size=(WIDTH, 640))
    shoot(page, 'company', [(2, page.locator('.ncase-hero, .nc-seat').first), (3, page.locator('.nc-dock button', has_text='Начать дело'))], page.get_by_text('Места за столом'))


def role(browser):
    page = start(browser, party(), size=(WIDTH, 660))
    tab(page, 'Досье')
    shoot(page, 'role', [(1, page.get_by_text('Знак Следствия')), (2, card(page, 'Тайна')), (3, page.locator('.ncase-tabs button', has_text='Досье'))], 0)


def place(browser):
    page = start(browser, party(), size=(WIDTH, 836))
    tab(page, 'Место')
    shoot(page, 'place', [(1, card(page, 'Твоё задание')), (2, page.locator('.ncase-room', has_text='Главный зал')), (3, page.locator('.ncase-room', has_text='Зимний сад'))],
          card(page, 'Твоё задание'))


def acts(browser):
    page = start(browser, party(self__traces=[{'text': 'На полке щель между книгами. Одну отсюда вынули.', 'observation_id': None}]), size=(WIDTH, 556))
    tab(page, 'Место')
    shoot(page, 'acts', [(1, card(page, 'Что сделать здесь')), (2, card(page, 'Здесь уже кто-то был'))], card(page, 'Что сделать здесь'))


def finds(browser):
    page = start(browser, party(), size=(WIDTH, 560))
    tab(page, 'Улики')
    page.locator('.ncase-evi-tile', has_text='Ключ с биркой').click()
    page.wait_for_timeout(500)
    shoot(page, 'finds', [(2, page.locator('.nc-sheet button', has_text='Показать столу')), (3, page.locator('.nc-evidence-kind'))], 0)


def match(browser):
    page = start(browser, party(self__matches={'rooms': ['library'], 'here': ['pair']}, self__observations=[]), size=(WIDTH, 640))
    tab(page, 'Улики')
    shoot(page, 'match', [(2, card(page, 'Есть что сличить')), (3, page.locator('.ncase-tabs button', has_text='Место'))], 0)


def talk(browser):
    page = start(browser, party(), size=(WIDTH, 700))
    page.evaluate('() => scrollTo(0, document.documentElement.scrollHeight)')
    page.wait_for_timeout(400)
    shoot(page, 'talk', [(1, page.locator('textarea, input[aria-label]').last), (2, page.locator('button', has_text='Герои · ')), (4, page.locator('.nc-dock button', has_text='Ведущий'))], 99999)


def hearing(browser):
    view = party(public__hearing={'id': 'h1', 'accuser': 'a1', 'suspect': 'watchman', 'opened_window': 3, 'resolve_window': 4, 'initial_citations': ['b0'], 'voters': 4, 'votes_cast': 2},
                 public__board=board(scene.LETTER, scene.CALENDAR))
    view['menu'].append(scene.VOTE)
    page = start(browser, view, size=(WIDTH, 820))
    page.locator('button', has_text='слушани').first.click()
    page.wait_for_timeout(600)
    shoot(page, 'hearing', [(2, card(page, 'Приложенные улики')), (3, page.locator('.nc-dock button', has_text='Поддержать').locator('xpath=..'))], 0)


def back(browser):
    page = start(browser, party(), size=(WIDTH, 470))
    tab(page, 'Место')
    shoot(page, 'back', [(1, page.locator('.ncase-ask'))], 0)


if __name__ == '__main__':
    every = [company, role, place, acts, finds, match, talk, hearing, back]
    with sync_playwright() as driver:
        edge = driver.chromium.launch(channel='msedge')
        for make in every:
            if len(sys.argv) < 2 or make.__name__ in sys.argv[1:]:
                make(edge)
        edge.close()