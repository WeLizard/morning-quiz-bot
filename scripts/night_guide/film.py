"""The film of the guide «Как играть» → web/mini_client/guide/guide.mp4 and its first picture video.webp.

    py -3 scripts/night_guide/film.py [folder with the voice: 1.wav … 9.wav]

The real client plays a training case (scene.py). Every screen is taken once, whole, and a camera moves over it: slow, eased, between pixels too,
with one screen melting into the next. (The first film scrolled and cut the live page, and was hard to watch: the owner, 2026-12-28.) One thought —
one or two moves; the words of SCRIPT stand below for those who watch without sound. They are said by ``F:/Cat_and_Mouse/scripts/drama3_say.py``
(Fish Audio Drama 3); ``voice.json`` beside this file is its task, ``voice.safetensors`` — the voice
(made up by the model, no living person); the records are kept in ``.local/night_guide_voice``.
"""
import base64
import io
import pathlib
import subprocess
import sys
import wave

from PIL import Image, ImageDraw, ImageFilter, ImageFont
from playwright.sync_api import sync_playwright

import scene
from scene import ROOT, act, board, line, party, start, tab, talk

OUT = ROOT / 'web' / 'mini_client' / 'guide'
FPS, W, H = 60, 720, 1280
VIEW = (405, 602)                            # the game above, the words below
S = W / VIEW[0]
GAME_H = round(VIEW[1] * S)
GAP = .9                                     # seconds of silence after every part
MELT = .55
SCRIPT = [
    'Ночной город — это детектив на несколько дней для компании друзей. В старом доме случилась беда, и разобраться в ней предстоит вам.',
    'Каждый берёт себе героя. У героя есть своя цель и своя тайна, и видишь их только ты.',
    'Новые действия приходят несколько раз в день, по три за раз. Заходи, когда удобно.',
    'На вкладке «Место» ходи по комнатам, осматривай вещи и расспрашивай людей. Ходить можно сколько угодно.',
    'Находку видишь только ты. Нажми «Показать столу», и о ней узнают все. Это бесплатно.',
    'Одна бумага мало что говорит. Сличи её с другой, и она расскажет больше.',
    'В «Гостиной» собираются все: игроки, ведущий и герои дома. Спрашивай прямо, но на слово не верь.',
    'Знаешь, кто виноват? Обвиняй и прикладывай улики. Стол решит голосованием.',
    'Запутался — нажми на знак вопроса, он подскажет, что делать. Удачи, детектив!',
]
FONT = ImageFont.truetype('C:/Windows/Fonts/seguisb.ttf', 32)
NOIR = ImageFont.truetype('C:/Windows/Fonts/georgiab.ttf', 78)
GOLD, INK = (255, 207, 107), (239, 228, 208)
JS = '''() => { window.steps = {}; window.chosen = null;
  window.act = (url, init) => { const body = init.body || {};
    if (url.endsWith('/intent')) { window.chosen = body.selection_id; const row = window.party.menu.find(item => item.quote?.selection_id === body.selection_id);
      return {kind: 'proposal', proposal: {proposal_id: 'p' + Date.now(), selection_id: body.selection_id, cost: row?.quote?.cost || 0}}; }
    if (url.endsWith('/confirm')) { if (window.steps[window.chosen]) window.party = window.steps[window.chosen]; return {receipt: {accepted: true}}; }
    if (url.endsWith('/talk')) { window.talk = window.steps.said; return window.talk; }
    return {receipt: {accepted: true}}; }; }'''
CALM = '*{animation:none!important;transition:none!important;scrollbar-width:none!important;caret-color:transparent!important;outline:none!important}html{scroll-behavior:auto!important}'


def ease(t):
    """Starts and stops gently (no speed and no jolt at either end)."""
    t = min(1, max(0, t))
    return t * t * t * (t * (6 * t - 15) + 10)


class Screen:
    """A screen of the game taken once: the whole page, the bars that stay and where the camera stands."""

    def __init__(self, page, y=0, flat=False):
        self.y, self.bars = y, []
        shot = lambda **how: Image.open(io.BytesIO(page.screenshot(**how))).convert('RGB')
        if flat:   # something lies over the page: it is one picture and the camera stands still
            self.whole = shot().resize((W, GAME_H))
            return
        tall = page.evaluate('() => document.documentElement.scrollHeight')
        page.evaluate('() => scrollTo(0, 200)')
        page.wait_for_timeout(120)
        bars = page.evaluate('''() => { const at = name => { const box = document.querySelector(name)?.getBoundingClientRect(); return box && [box.top, box.bottom]; };
            return {top: (at('.ncase-tabs') || at('.nc-bar') || [0, 0])[1], dock: at('.nc-dock')?.[0] ?? null}; }''')
        still = shot()
        self.bars.append((0, still.crop((0, 0, W, round(bars['top'] * S)))))
        if bars['dock'] is not None:
            self.bars.append((round(bars['dock'] * S), still.crop((0, round(bars['dock'] * S), W, GAME_H))))
        page.add_style_tag(content='.nc-dock.filmed{visibility:hidden!important}')
        page.evaluate("() => document.querySelector('.nc-dock')?.classList.add('filmed')")
        page.set_viewport_size({'width': VIEW[0], 'height': max(VIEW[1], tall)})
        page.evaluate('() => scrollTo(0, 0)')
        page.wait_for_timeout(200)
        self.whole = shot()
        page.set_viewport_size({'width': VIEW[0], 'height': VIEW[1]})
        page.evaluate("() => document.querySelector('.nc-dock')?.classList.remove('filmed')")
        page.wait_for_timeout(120)
        self.end = max(0, self.whole.height / S - VIEW[1])

    def view(self, y=None):
        y = self.y if y is None else y
        frame = self.whole.transform((W, GAME_H), Image.AFFINE, (1, 0, 0, 0, 1, y * S), Image.BILINEAR)
        for top, bar in self.bars:
            frame.paste(bar, (0, top))
        return frame


def words(text):
    """The strip with one part's words."""
    strip = Image.new('RGB', (W, H - GAME_H), (18, 16, 12))
    pen, lines, row = ImageDraw.Draw(strip), [], ''
    pen.line((0, 0, W, 0), fill=(120, 96, 52), width=3)
    for word in text.split():
        longer = f'{row} {word}'.strip()
        if FONT.getlength(longer) > W - 90:
            lines.append(row)
            row = word
        else:
            row = longer
    lines.append(row)
    top = (strip.height - 44 * len(lines)) / 2
    for i, one in enumerate(lines):
        pen.text((W / 2, top + 44 * i + 22), one, font=FONT, fill=INK, anchor='mm')
    return strip


class Film:
    def __init__(self, browser, sink):
        self.browser, self.sink, self.count = browser, sink, 0
        self.page = self.screen = self.last = self.strip = self.first = None
        self.fresh = None         # the strip that is melting in: (old, new, frame it began at)

    # --- one frame -----------------------------------------------------------------
    def emit(self, game):
        self.last = game
        strip = self.strip
        if self.fresh:
            old, new, since = self.fresh
            t = (self.count - since) / (MELT * FPS)
            strip = Image.blend(old, new, ease(t)) if t < 1 else new
            if t >= 1:
                self.fresh = None
        frame = Image.new('RGB', (W, H))
        frame.paste(game, (0, 0))
        frame.paste(strip, (0, GAME_H))
        self.sink.write(frame.tobytes())
        if self.count == int(1.5 * FPS):
            self.first = frame
        self.count += 1

    def say(self, text):
        new = words(text)
        self.fresh = (self.strip, new, self.count) if self.strip else None
        self.strip = new
        self.began = self.count

    def since(self):
        return (self.count - self.began) / FPS

    # --- moves ----------------------------------------------------------------------
    def run(self, seconds, draw):
        n = max(1, round(seconds * FPS))
        for i in range(1, n + 1):
            self.emit(draw(i / n))

    def hold(self, seconds):
        if seconds > 0:
            still = self.last
            self.run(seconds, lambda t: still)

    def until(self, second):
        self.hold(second - self.since())

    def melt(self, screen, seconds=MELT):
        old, new = self.last, screen.view()
        self.screen = screen
        if old is None:
            return self.emit(new)
        self.run(seconds, lambda t: Image.blend(old, new, ease(t)))

    def pan(self, target, seconds=1.6):
        """The camera goes down (or up) to ``target``: pixels of the page or a locator to bring under the tabs."""
        to = target if isinstance(target, (int, float)) else self.spot(target)[1] - 135
        begin, to = self.screen.y, min(self.screen.end, max(0, to))
        seconds = max(seconds, abs(to - begin) / 190)     # a long way is not a fast one: the eye has to keep up
        self.run(seconds, lambda t: self.screen.view(begin + (to - begin) * ease(t)))
        self.screen.y = to

    def spot(self, target):
        """Where a node lies on the page, whatever the live page shows now: (left, top, width, height)."""
        return target.first.evaluate('node => { const box = node.getBoundingClientRect(); return [box.left, box.top + scrollY, box.width, box.height]; }')

    def here(self, target, fixed=False):
        left, top, width, height = self.spot(target)
        return (left, top - (self.page.evaluate('scrollY') if fixed else self.screen.y), width, height)

    def ring(self, target, seconds=1.5, fixed=False):
        """A soft light around the thing the words are about."""
        left, top, width, height = (value * S for value in self.here(target, fixed))
        glow = Image.new('L', (W, GAME_H), 0)
        ImageDraw.Draw(glow).rounded_rectangle((left - 8, top - 8, left + width + 8, top + height + 8), 24, outline=255, width=6)
        soft = glow.filter(ImageFilter.GaussianBlur(9)).point(lambda v: min(255, v * 2))
        light = Image.composite(glow, soft, glow)
        plain, gold = self.last, Image.new('RGB', (W, GAME_H), GOLD)
        lit = Image.composite(gold, plain, light)
        self.run(.45, lambda t: Image.blend(plain, lit, ease(t)))
        self.run(max(.1, seconds - .9), lambda t: lit)
        self.run(.45, lambda t: Image.blend(lit, plain, ease(t)))

    def tap(self, target, fixed=False, then=None):
        """A finger comes, presses and leaves; ``then`` does it in the game and gives the next screen."""
        left, top, width, height = self.here(target, fixed)
        x, y, plain = (left + width / 2) * S, (top + height / 2) * S, self.last

        def finger(dx, dy, alpha, press=0.):
            over = Image.new('RGBA', (W, GAME_H), (0, 0, 0, 0))
            pen = ImageDraw.Draw(over)
            if press:
                r = 24 + 46 * press
                pen.ellipse((x - r, y - r, x + r, y + r), outline=(*GOLD, int(220 * (1 - press))), width=6)
            r = 25 - 4 * (1 - abs(2 * press - 1) if press else 0)
            pen.ellipse((x + dx - r, y + dy - r, x + dx + r, y + dy + r), fill=(255, 255, 255, int(130 * alpha)), outline=(255, 255, 255, int(235 * alpha)), width=4)
            frame = plain.copy()
            frame.paste(over, (0, 0), over)
            return frame
        self.run(.75, lambda t: finger(70 * (1 - ease(t)), 110 * (1 - ease(t)), ease(min(1, t * 1.8))))
        self.run(.45, lambda t: finger(0, 0, 1, t))
        self.last = finger(0, 0, 1)
        if then:
            self.page.evaluate('y => scrollTo(0, y)', self.screen.y)
            self.melt(then())
        else:
            self.run(.3, lambda t: finger(0, 0, 1 - ease(t)))

    # --- the game --------------------------------------------------------------------
    def open(self, view, lines=None, on=None, **steps):
        if self.page:
            self.page.context.close()
        self.page = start(self.browser, view, lines, size=VIEW, scale=S)
        self.page.add_style_tag(content=CALM)
        self.page.evaluate(JS)
        self.page.evaluate('steps => Object.assign(window.steps, steps)', steps)
        if on:
            tab(self.page, on)
        self.page.evaluate('() => document.activeElement?.blur?.()')

    def click(self, target, wait=700):
        target.first.click()
        self.page.wait_for_timeout(wait)
        self.page.evaluate('() => document.activeElement?.blur?.()')

    def button(self, name):
        return self.page.locator('button', has_text=name)

    def card(self, title):
        return self.page.locator('.nc-card', has=self.page.get_by_text(title, exact=True))


def picture(browser, name):
    page = start(browser, party(), size=(100, 100), scale=1)
    data = page.evaluate('''async url => { const blob = await (await fetch(url)).blob(); return await new Promise(done => { const r = new FileReader(); r.onload = () => done(r.result); r.readAsDataURL(blob); }); }''',
                         f'/app/night/packs/{scene.PACK}/{name}')
    page.context.close()
    return Image.open(io.BytesIO(base64.b64decode(data.split(',')[1]))).convert('RGB')


class Title:
    """A room of the house with the name of the game; it breathes slowly."""

    def __init__(self, art, small, begin=1.0, end=1.08):
        self.art, self.begin, self.end = art, begin, end
        dark = Image.new('RGBA', (W, GAME_H), (0, 0, 0, 0))
        pen = ImageDraw.Draw(dark)
        for row in range(GAME_H):
            pen.line((0, row, W, row), fill=(8, 9, 11, int(60 + 150 * abs(row / GAME_H - .15) ** .8)))
        pen.text((W / 2, GAME_H * .60), small, font=FONT, fill=(*GOLD, 255), anchor='mm')
        pen.text((W / 2, GAME_H * .68), 'Ночной город', font=NOIR, fill=(255, 255, 255, 255), anchor='mm')
        self.dark = dark

    def view(self, t=0.):
        ratio = W / GAME_H
        width = min(self.art.width, self.art.height * ratio) / (self.begin + (self.end - self.begin) * t)
        k, height = width / W, width / ratio
        game = self.art.transform((W, GAME_H), Image.AFFINE, (k, 0, (self.art.width - width) / 2, 0, k, (self.art.height - height) / 2), Image.BICUBIC)
        game.paste(self.dark, (0, 0), self.dark)
        return game


# --- the parts: the length is that of the words -----------------------------------------
def intro(film, length):
    title = Title(ART['hall'], 'ДЕТЕКТИВ ДЛЯ КОМПАНИИ')
    film.run(length, title.view)


def role(film, length):
    film.page = start(film.browser, scene.lobby(), size=VIEW, scale=S)
    film.page.add_style_tag(content=CALM)
    film.melt(Screen(film.page))
    film.pan(film.page.get_by_text('Места за столом'), 1.5)
    film.until(length * .42)
    film.open(party(self__task=None), on='Досье')
    film.melt(Screen(film.page))
    film.until(length * .62)
    film.ring(film.card('Тайна') if film.here(film.card('Тайна'))[1] < 420 else film.card('Цель'), 1.7)


def window(film, length):
    film.open(party(self__task=None), on='Гостиная')
    film.melt(Screen(film.page))
    film.ring(film.card('Дни дела'), max(1.6, length * .32))
    film.until(length * .52)
    tab(film.page, 'Место')
    film.melt(Screen(film.page, 70))
    film.ring(film.page.locator('.ncase-hero-row'), 1.8)


def place(film, length):
    quiet = {'public__board': board(scene.CALENDAR, scene.RUMOUR), 'self__task': None, 'self__nearby': []}
    found = party(self__ap=2, self__observations=[scene.KEY, {**scene.LETTER, 'source': {'kind': 'action', 'window_idx': 4, 'location': 'library'}}], **quiet)
    found['menu'] = [row for row in found['menu'] if row.get('label') != 'Осмотреть стол']
    film.open(party(**quiet), on='Место', sdesk=found)
    film.melt(Screen(film.page))
    film.pan(film.card('Что сделать здесь'), 1.7)

    def look():
        film.click(film.button('Осмотреть стол'))
        film.click(film.page.locator('.nc-dock .qw-btn.primary').last, 900)
        screen = Screen(film.page)
        screen.y = min(screen.end, film.spot(film.card('Найдено здесь'))[1] - 135)
        return screen
    film.tap(film.button('Осмотреть стол'), then=look)
    film.until(length * .72)
    film.pan(film.card('Карта'), 1.6)


def finds(film, length):
    shown = party(public__board=board(scene.LETTER, scene.CALENDAR, scene.RUMOUR, scene.KEY), self__task=None)
    shown['public']['board'][-1]['owner_account_id'] = scene.ME
    film.open(party(self__task=None), on='Улики', pin=shown)
    screen = Screen(film.page)
    screen.y = min(screen.end, film.spot(film.card('Твои находки'))[1] - 135)
    film.melt(screen)
    film.until(1.3)

    def look():
        film.click(film.page.locator('.ncase-evi-tile', has_text='Ключ с биркой'))
        return Screen(film.page, flat=True)
    film.tap(film.page.locator('.ncase-evi-tile', has_text='Ключ с биркой'), then=look)
    film.until(length * .5)

    def show():
        film.click(film.page.locator('.nc-sheet button', has_text='Показать столу'))
        film.click(film.page.locator('.nc-dock .qw-btn.primary').last, 900)
        film.page.evaluate("() => document.querySelectorAll('.nc-alert').forEach(node => node.remove())")
        return Screen(film.page, 150)
    film.tap(film.page.locator('.nc-sheet button', has_text='Показать столу'), fixed=True, then=show)
    film.ring(film.page.locator('.ncase-evi-tile', has_text='Ключ с биркой'), 1.6)


def match(film, length):
    film.open(party(self__matches={'rooms': ['library'], 'here': ['pair']}, self__task=None, self__observations=[], self__nearby=[],
                    menu=[act('pair', 'Сличить письмо с календарём'), act('shelf', 'Осмотреть полку'), scene.move('main_hall', 'Главный зал')],
                    self__house=scene.house('library', library={'look': ['Осмотреть полку'], 'match': 1}, winter_garden={'match': 0})), on='Улики')
    film.melt(Screen(film.page))
    film.ring(film.card('Есть что сличить'), max(1.6, length * .36))
    film.until(length * .52)
    tab(film.page, 'Место')
    screen = Screen(film.page)
    screen.y = min(screen.end, film.spot(film.card('Сличить находки'))[1] - 135)
    film.melt(screen)
    film.ring(film.card('Сличить находки'), 1.7)


def room(film, length):
    asked = line('l4', 'investigator', 'А кто жёг свечу?', minute=3, mine=True)
    answer = line('l5', 'housekeeper', 'Кто жёг, тот пусть сам и скажет. Моё дело — ключи.', 'hero', 3)
    film.open(party(self__task=None), on='Гостиная', said=talk([*scene.TALK, asked, answer]))
    bottom = lambda: film.page.evaluate('() => scrollTo(0, document.documentElement.scrollHeight)')
    screen = Screen(film.page)
    screen.y = screen.end
    film.melt(screen)
    film.until(length * .34)
    box, text = film.page.locator('textarea').last, 'А кто жёг свечу?'
    bottom()
    for i in range(1, len(text) + 1):
        box.fill(text[:i])
        still = Image.open(io.BytesIO(film.page.screenshot())).convert('RGB').resize((W, GAME_H))
        top = screen.bars[-1][0]
        frame = screen.view()
        frame.paste(still.crop((0, top, W, GAME_H)), (0, top))
        film.run(.075, lambda t: frame)

    def said():
        film.click(film.button('Сказать'), 900)
        bottom()
        after = Screen(film.page)
        after.y = after.end
        return after
    film.tap(film.button('Сказать'), fixed=True, then=said)


def hearing(film, length):
    view = party(public__hearing={'id': 'h1', 'accuser': 'a1', 'suspect': 'watchman', 'opened_window': 3, 'resolve_window': 4, 'initial_citations': ['b0'], 'voters': 4, 'votes_cast': 2},
                 public__board=board(scene.LETTER, scene.CALENDAR), self__task=None)
    view['menu'].append(scene.VOTE)
    film.open(view)
    film.click(film.button('слушани'))
    film.melt(Screen(film.page))
    film.until(length * .26)
    film.pan(film.card('Приложенные улики'), 1.8)
    film.until(length * .66)
    film.tap(film.page.locator('.nc-dock button', has_text='Поддержать'), fixed=True)


def outro(film, length):
    film.open(party(self__task=None), on='Место')
    film.melt(Screen(film.page))

    def ask():
        film.click(film.page.locator('.ncase-ask'), 900)
        return Screen(film.page, flat=True)
    film.tap(film.page.locator('.ncase-ask'), fixed=True, then=ask)
    film.until(length * .62)
    title = Title(ART['garden'], 'УДАЧИ, ДЕТЕКТИВ', 1.06, 1.0)
    film.melt(title, .8)
    film.run(max(2.2, length - film.since() + 1.2), title.view)


PARTS = [intro, role, window, place, finds, match, room, hearing, outro]


def seconds(file):
    with wave.open(str(file)) as sound:
        return sound.getnframes() / sound.getframerate()


if __name__ == '__main__':
    voice = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
    silent = OUT / 'silent.mp4'
    with sync_playwright() as driver:
        browser = driver.chromium.launch(channel='msedge')
        ART = {'hall': picture(browser, 'assets/location_main_hall_night.webp'), 'garden': picture(browser, 'assets/location_winter_garden_night.webp')}
        coder = subprocess.Popen(['ffmpeg', '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-', '-c:v', 'libx264',
                                  '-preset', 'slow', '-crf', '26', '-pix_fmt', 'yuv420p', '-g', str(FPS * 4), '-movflags', '+faststart', str(silent)], stdin=subprocess.PIPE)
        film, marks = Film(browser, coder.stdin), []
        for i, (part, text) in enumerate(zip(PARTS, SCRIPT), 1):
            said = voice / f'{i}.wav' if voice else None
            length = (seconds(said) if said and said.exists() else len(text) / 13) + GAP
            film.say(text)
            marks.append(film.count / FPS)
            part(film, length)
            film.until(length)
            print(f'{part.__name__}: слова {length:.1f} с, картинка {film.since():.1f} с', getattr(film.page, 'errors', '') or '', flush=True)
        coder.stdin.close()
        assert coder.wait() == 0
        browser.close()
    film.first.save(OUT / 'video.webp', quality=84, method=6)
    if voice:
        inputs = sum((['-i', str(voice / f'{i}.wav')] for i in range(1, len(SCRIPT) + 1)), [])
        mix = ''.join(f'[{i}:a]adelay={int(marks[i - 1] * 1000 + 350)}:all=1[a{i}];' for i in range(1, len(SCRIPT) + 1))
        mix += ''.join(f'[a{i}]' for i in range(1, len(SCRIPT) + 1)) + f'amix=inputs={len(SCRIPT)}:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11[out]'
        subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', str(silent), *inputs, '-filter_complex', mix, '-map', '0:v', '-map', '[out]', '-c:v', 'copy', '-c:a', 'aac',
                        '-b:a', '112k', '-ar', '44100', '-movflags', '+faststart', str(OUT / 'guide.mp4')], check=True)
        silent.unlink()
    else:
        silent.replace(OUT / 'guide.mp4')
    print('готово', f'{film.count / FPS:.1f} с', (OUT / 'guide.mp4').stat().st_size // 1024, 'КБ')