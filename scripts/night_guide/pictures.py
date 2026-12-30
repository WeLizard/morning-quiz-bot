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
MARKS = '''marks => { for (const [number, box] of marks) {
  const ring = document.createElement('div'), dot = document.createElement('div');
  ring.style.cssText = `position:absolute;z-index:90;left:${box.x - 5}px;top:${box.y + scrollY - 5}px;width:${box.width + 10}px;height:${box.height + 10}px;border:3px solid #ffcf6b;border-radius:16px;box-shadow:0 0 18px rgb(255 200 90/.55);pointer-events:none`;
  dot.textContent = number;
  dot.style.cssText = `position:absolute;z-index:91;left:${Math.min(box.x + box.width - 18, innerWidth - 36)}px;top:${box.y + scrollY - 20}px;width:32px;height:32px;border-radius:50%;display:grid;place-items:center;background:#ffcf6b;color:#1a1206;font:800 17px/1 system-ui;box-shadow:0 2px 8px rgb(0 0 0/.6)`;
  document.body.append(ring, dot); } }'''


def shoot(page, name, marks, top):
    """``marks`` — (number, locator); ``top`` — the locator the picture begins with, or a number of pixels."""
    page.add_style_tag(content='*{animation:none!important;transition:none!important;scrollbar-width:none!important}')
    if not isinstance(top, (int, float)):
        top.evaluate('node => scrollTo(0, node.getBoundingClientRect().top + scrollY - 128)')
    else:
        page.evaluate('y => scrollTo(0, y)', top)
    page.wait_for_timeout(500)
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
    shoot(page, 'hearing', [(2, card(page, 'Приложенные улики')), (3, page.locator('.nc-dock button').first)], 0)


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