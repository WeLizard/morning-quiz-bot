"""The film of the guide «Как играть» → web/mini_client/guide/guide.mp4 and its first picture video.webp.

    py -3 scripts/night_guide/film.py [folder with the voice: 1.wav … 9.wav]

The real client plays a training case (scene.py) frame by frame, so the picture never stutters; the words of SCRIPT stand below it, for those who
watch without sound. With a voice every part lasts as long as its record, without one — as long as it takes to read. The words are said by
``F:/Cat_and_Mouse/scripts/drama3_say.py`` (Fish Audio Drama 3); ``voice.json`` beside this file is its task.
"""
import copy
import io
import pathlib
import subprocess
import sys
import tempfile
import wave

from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright

import scene
from scene import HOST, ROOT, act, board, line, party, start, tab, talk

OUT = ROOT / 'web' / 'mini_client' / 'guide'
FPS, W, H = 30, 720, 1280
VIEW, SCALE = (405, 602), W / 405            # the game above, the words below
GAME_H = round(VIEW[1] * SCALE)
SCRIPT = [
    'Ночной город — это детектив на неделю для компании друзей. В старом доме случилась беда, и разобраться в ней предстоит вам.',
    'Каждый берёт себе героя. У героя есть своя цель и своя тайна, и видишь их только ты.',
    'Утром и вечером открывается новое окно. В каждом у тебя три действия.',
    'На вкладке «Место» ходи по комнатам, осматривай вещи и расспрашивай людей. Ходить можно сколько угодно.',
    'Находку видишь только ты. Нажми «Показать столу», и о ней узнают все. Это бесплатно.',
    'Одна бумага мало что говорит. Сличи её с другой, и она расскажет больше.',
    'В «Гостиной» собираются все: игроки, ведущий и герои дома. Спрашивай прямо, но на слово не верь.',
    'Знаешь, кто виноват? Обвиняй и прикладывай улики. Стол решит голосованием.',
    'Запутался — нажми на знак вопроса, он подскажет, что делать. Удачи, детектив!',
]
FONT = ImageFont.truetype('C:/Windows/Fonts/seguisb.ttf', 32)
GOLD, INK = (255, 207, 107), (239, 228, 208)
JS = '''() => { window.steps = {}; window.chosen = null;
  window.act = (url, init) => { const body = init.body || {};
    if (url.endsWith('/intent')) { window.chosen = body.selection_id; const row = window.party.menu.find(item => item.quote?.selection_id === body.selection_id);
      return {kind: 'proposal', proposal: {proposal_id: 'p' + Date.now(), selection_id: body.selection_id, cost: row?.quote?.cost || 0}}; }
    if (url.endsWith('/confirm')) { if (window.steps[window.chosen]) window.party = window.steps[window.chosen]; return {receipt: {accepted: true}}; }
    if (url.endsWith('/talk')) { window.talk = window.steps.said; return window.talk; }
    return {receipt: {accepted: true}}; }; }'''


def ease(t):
    return t * t * (3 - 2 * t)


class Film:
    def __init__(self, folder):
        self.folder, self.count, self.page, self.finger, self.tapped, self.words = folder, 0, None, None, None, []

    # --- the frame -------------------------------------------------------------
    def compose(self, game):
        frame = Image.new('RGB', (W, H), (11, 12, 15))
        frame.paste(game, (0, 0))
        over = Image.new('RGBA', (W, H), (0, 0, 0, 0))
        pen = ImageDraw.Draw(over)
        if self.finger:
            x, y = self.finger[0] * SCALE, self.finger[1] * SCALE
            if self.tapped is not None:
                r = 26 + 60 * self.tapped
                pen.ellipse((x - r, y - r, x + r, y + r), outline=(*GOLD, int(230 * (1 - self.tapped))), width=6)
            pen.ellipse((x - 24, y - 24, x + 24, y + 24), fill=(255, 255, 255, 120), outline=(255, 255, 255, 230), width=4)
        pen.rectangle((0, GAME_H, W, H), fill=(18, 16, 12, 255))
        pen.line((0, GAME_H, W, GAME_H), fill=(*GOLD, 160), width=3)
        lines, row = [], ''
        for word in self.words:
            longer = f'{row} {word}'.strip()
            if FONT.getlength(longer) > W - 90:
                lines.append(row); row = word
            else:
                row = longer
        lines.append(row)
        top = GAME_H + (H - GAME_H - 44 * len(lines)) / 2
        for i, text in enumerate(lines):
            pen.text((W / 2, top + 44 * i + 22), text, font=FONT, fill=(*INK, 255), anchor='mm')
        frame.paste(over, (0, 0), over)
        frame.save(self.folder / f'{self.count:05d}.jpg', quality=93)
        self.count += 1

    def shot(self):
        return Image.open(io.BytesIO(self.page.screenshot(type='jpeg', quality=95))).convert('RGB').resize((W, GAME_H))

    # --- moves; each takes a time in seconds --------------------------------------
    def hold(self, seconds):
        still = self.shot()
        for _ in range(round(seconds * FPS)):
            self.compose(still)

    def scroll(self, seconds, to):
        """``to`` — pixels or a locator to bring under the tabs."""
        if not isinstance(to, (int, float)):
            to = to.first.evaluate('node => node.getBoundingClientRect().top + scrollY - 125')
        begin, n = self.page.evaluate('scrollY'), round(seconds * FPS)
        for i in range(1, n + 1):
            self.page.evaluate('y => scrollTo({top: y, behavior: "instant"})', begin + (to - begin) * ease(i / n))
            self.compose(self.shot())

    def tap(self, target, seconds=.7):
        box = target.first.bounding_box()
        end = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
        begin, still, n = self.finger or (VIEW[0] * .8, VIEW[1] * .95), self.shot(), round(seconds * FPS)
        for i in range(1, n + 1):
            t = ease(i / n)
            self.finger = begin[0] + (end[0] - begin[0]) * t, begin[1] + (end[1] - begin[1]) * t
            self.compose(still)
        for i in range(8):
            self.tapped = i / 8
            self.compose(still)
        self.tapped = None
        target.first.click()
        self.page.wait_for_timeout(700)

    def type(self, place, text, seconds):
        for i in range(1, len(text) + 1):
            place.fill(text[:i])
            still = self.shot()
            for _ in range(max(1, round(seconds * FPS / len(text)))):
                self.compose(still)

    def open(self, view, lines=None, **steps):
        self.finger = None
        self.page = start(self.browser, view, lines, size=VIEW, scale=2)
        self.page.add_style_tag(content='*{animation:none!important;transition:none!important;scrollbar-width:none!important;caret-color:transparent!important}html{scroll-behavior:auto!important}')
        self.page.evaluate(JS)
        self.page.evaluate('steps => Object.assign(window.steps, steps)', steps)

    def button(self, name):
        return self.page.locator('button', has_text=name)

    def card(self, title):
        return self.page.locator('.nc-card', has=self.page.get_by_text(title, exact=True))


def picture(name):
    page = scene.start(FILM.browser, party(), size=(100, 100), scale=1)
    data = page.evaluate('''async url => { const blob = await (await fetch(url)).blob(); return await new Promise(done => { const r = new FileReader(); r.onload = () => done(r.result); r.readAsDataURL(blob); }); }''',
                         f'/app/night/packs/{scene.PACK}/{name}')
    page.context.close()
    import base64
    return Image.open(io.BytesIO(base64.b64decode(data.split(',')[1]))).convert('RGB')


def title_card(film, seconds, art, small, big, zoom=(1.0, 1.12)):
    noir = ImageFont.truetype('C:/Windows/Fonts/georgiab.ttf', 78)
    n = round(seconds * FPS)
    ratio = W / GAME_H
    width = min(art.width, art.height * ratio)
    for i in range(n):
        k = 1 / (zoom[0] + (zoom[1] - zoom[0]) * i / n)
        w, h = width * k, width * k / ratio
        x, y = (art.width - w) / 2, (art.height - h) / 2
        game = art.resize((W, GAME_H), Image.LANCZOS, box=(x, y, x + w, y + h))
        dark = Image.new('RGBA', (W, GAME_H), (0, 0, 0, 0))
        pen = ImageDraw.Draw(dark)
        for row in range(GAME_H):
            pen.line((0, row, W, row), fill=(8, 9, 11, int(60 + 150 * abs(row / GAME_H - .15) ** .8)))
        pen.text((W / 2, GAME_H * .60), small, font=FONT, fill=(*GOLD, 255), anchor='mm')
        pen.text((W / 2, GAME_H * .68), big, font=noir, fill=(255, 255, 255, 255), anchor='mm')
        game.paste(dark, (0, 0), dark)
        film.compose(game)


# --- the parts: each gets its length and leaves the rest to a still picture -------------
def intro(film, length):
    title_card(film, length, ART['hall'], 'ДЕТЕКТИВ НА НЕДЕЛЮ', 'Ночной город')


def role(film, length):
    film.page = scene.start(film.browser, scene.lobby(), size=VIEW, scale=2)
    film.finger = None
    film.scroll(1.4, film.page.get_by_text('Места за столом'))
    film.hold(.8)
    film.page.context.close()
    film.open(party())
    tab(film.page, 'Досье')
    film.hold(1.4)
    film.scroll(1.2, film.card('Цель'))


def window(film, length):
    film.open(party())
    film.hold(length * .55)
    film.tap(film.page.locator('.ncase-tabs button', has_text='Место'))
    film.scroll(.8, 60)


def place(film, length):
    found = party(self__ap=2, self__observations=[scene.KEY, scene.LETTER], public__board=board(scene.CALENDAR, scene.RUMOUR), self__task=None)
    found['menu'] = [row for row in found['menu'] if row.get('label') != 'Осмотреть стол']
    garden = copy.deepcopy(found)
    garden['self']['location'], garden['self']['traces'] = 'winter_garden', []
    garden['menu'] = [act('tub', 'Осмотреть кадку'), scene.move('main_hall', 'Главный зал'), scene.move('library', 'Библиотека')]
    film.open(party(public__board=board(scene.CALENDAR, scene.RUMOUR), self__task=None), sdesk=found, mwinter_garden=garden)
    tab(film.page, 'Место')
    film.scroll(.9, film.card('Что сделать здесь'))
    film.tap(film.button('Осмотреть стол'))
    film.tap(film.page.locator('.nc-dock button.primary, .nc-dock .qw-btn.primary').last, .5)
    film.scroll(.6, film.card('Куда пойти'))
    film.tap(film.page.locator('.ncase-go', has_text='Зимний сад'))
    film.page.evaluate('scrollTo(0, 0)')


def finds(film, length):
    shown = party(public__board=board(scene.LETTER, scene.CALENDAR, scene.RUMOUR, scene.KEY), self__task=None)
    shown['public']['board'][-1]['owner_account_id'] = scene.ME
    film.open(party(self__task=None), pin=shown)
    tab(film.page, 'Улики')
    film.scroll(.9, film.card('Твои находки'))
    film.tap(film.page.locator('.ncase-evi-tile', has_text='Ключ с биркой'))
    film.hold(.7)
    film.tap(film.page.locator('.nc-sheet button', has_text='Показать столу'))
    more = film.page.locator('.nc-dock button', has_text='Показать')
    if more.count():
        film.tap(more, .4)
    film.scroll(.7, 0)


def match(film, length):
    film.open(party(self__matches={'rooms': ['library'], 'here': ['pair']}, self__task=None, self__observations=[],
                    menu=[act('pair', 'Сличить письмо с календарём'), act('shelf', 'Осмотреть полку'), scene.move('main_hall', 'Главный зал')]))
    tab(film.page, 'Улики')
    film.hold(1.5)
    film.tap(film.page.locator('.ncase-tabs button', has_text='Место'), .6)
    film.scroll(.9, film.card('Сличить находки'))


def room(film, length):
    asked = line('l4', 'investigator', 'А кто жёг свечу?', minute=3, mine=True)
    answer = line('l5', 'housekeeper', 'Кто жёг, тот пусть сам и скажет. Моё дело — ключи.', 'hero', 3)
    film.open(party(self__task=None), said=talk([*scene.TALK, asked, answer]))
    film.page.evaluate('scrollTo(0, document.documentElement.scrollHeight)')
    film.hold(1.2)
    box = film.page.locator('textarea').last
    film.tap(box, .5)
    film.type(box, 'А кто жёг свечу?', 1.1)
    film.tap(film.button('Сказать'), .4)
    film.page.evaluate('scrollTo(0, document.documentElement.scrollHeight)')


def hearing(film, length):
    view = party(public__hearing={'id': 'h1', 'accuser': 'a1', 'suspect': 'watchman', 'opened_window': 3, 'resolve_window': 4, 'initial_citations': ['b0'], 'voters': 4, 'votes_cast': 2},
                 public__board=board(scene.LETTER, scene.CALENDAR), self__task=None)
    view['menu'].append(scene.VOTE)
    film.open(view)
    film.button('слушани').first.click()
    film.page.wait_for_timeout(600)
    film.hold(1.3)
    film.scroll(1.2, 230)
    film.tap(film.page.locator('.nc-dock button', has_text='Поддержать'))


def outro(film, length):
    film.open(party(self__task=None))
    tab(film.page, 'Место')
    film.tap(film.page.locator('.ncase-ask'), .9)
    film.page.wait_for_timeout(500)
    film.hold(1.3)
    film.finger = None
    title_card(film, max(1.6, length - film.since()), ART['garden'], 'УДАЧИ, ДЕТЕКТИВ', 'Ночной город', (1.1, 1.0))


PARTS = [intro, role, window, place, finds, match, room, hearing, outro]


def seconds(file):
    with wave.open(str(file)) as sound:
        return sound.getnframes() / sound.getframerate()


if __name__ == '__main__':
    voice = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
    gap = .45
    lengths = [(seconds(voice / f'{i}.wav') if voice else len(text) / 14.5) + gap for i, text in enumerate(SCRIPT, 1)]
    with tempfile.TemporaryDirectory(dir='F:/Temp') as spot, sync_playwright() as driver:
        folder = pathlib.Path(spot)
        FILM = film = Film(folder)
        film.browser = driver.chromium.launch(channel='msedge')
        ART = {'hall': picture('assets/location_main_hall_night.webp'), 'garden': picture('assets/location_winter_garden_night.webp')}
        marks = []
        for part, text, length in zip(PARTS, SCRIPT, lengths):
            begin = film.count
            film.words, film.since = text.split(), lambda begin=begin: (film.count - begin) / FPS
            marks.append(begin / FPS)
            part(film, length)
            left = length - film.since()
            if left > 0 and film.page and part not in (intro, outro):
                film.hold(left)
            print(f'{part.__name__}: слова {length:.1f} с, картинка {film.since():.1f} с', getattr(film.page, 'errors', '') or '', flush=True)
        film.browser.close()
        OUT.mkdir(exist_ok=True)
        command = ['ffmpeg', '-y', '-v', 'error', '-framerate', str(FPS), '-i', str(folder / '%05d.jpg')]
        if voice:
            for i in range(1, len(SCRIPT) + 1):
                command += ['-i', str(voice / f'{i}.wav')]
            mix = ''.join(f'[{i}:a]adelay={int(marks[i - 1] * 1000 + 150)}:all=1[a{i}];' for i in range(1, len(SCRIPT) + 1))
            mix += ''.join(f'[a{i}]' for i in range(1, len(SCRIPT) + 1)) + f'amix=inputs={len(SCRIPT)}:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11[out]'
            command += ['-filter_complex', mix, '-map', '0:v', '-map', '[out]', '-c:a', 'aac', '-b:a', '112k', '-ar', '44100']
        command += ['-c:v', 'libx264', '-preset', 'slow', '-crf', '25', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', str(OUT / 'guide.mp4')]
        subprocess.run(command, check=True)
        Image.open(folder / f'{int(1.5 * FPS):05d}.jpg').save(OUT / 'video.webp', quality=84, method=6)
        print('готово', f'{film.count / FPS:.1f} с', (OUT / 'guide.mp4').stat().st_size // 1024, 'КБ')