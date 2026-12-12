"""Preview of «Карта звездочёта» (FARM_DYEWORKS_AND_ENDGAME.md §4а.9 part 4) for the owner's approval: a chapter scene,
the last chapter with the map sheet and the keepsake, and the journal of sheets, on a phone, day and night.

    python scripts/art/village/preview_star_map.py

Uses the installed far lands art and manifest (qw_farm/static) and keepsake_art.js through keepsakes_sheet.js.
Writes .local/village-generator/star-map-preview/*.png. Nothing is written into qw_farm/static.
"""
from __future__ import annotations

import base64
import html
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import harness  # noqa: E402
from harness import ROOT, STATIC  # noqa: E402

OUT = ROOT / '.local' / 'village-generator' / 'star-map-preview'
LANDS = json.loads((STATIC / 'far_lands_manifest.js').read_text(encoding='utf-8').split('export const FAR_LANDS = ', 1)[1].rstrip().rstrip(';'))
SHEETS = {'flood_meadows': 'Река и луга', 'steppe_kurgan': 'Курган', 'stone_quarry': 'Карьер', 'south_caravan': 'Караванная тропа',
          'sea_coast': 'Берег', 'mountain_pasture': 'Пастбище', 'north_taiga': 'Тайга', 'old_observatory': 'Купол'}


def piece(land: str, cls: str, extra: str = '') -> str:
    """A div showing the land's piece of the paved map, like the land sheet's hero (--bs/--bx/--by)."""
    x0, y0, x1, y1 = LANDS['lands'][land]['box']
    w, h = x1 - x0, y1 - y0
    return (f'<div class="{cls}" style="background-size:{2400 / w * 100:.2f}% auto;background-position:{x0 / (2400 - w) * 100:.2f}% '
            f'{max(0, y0) / (1800 - h) * 100:.2f}%;aspect-ratio:{w:.0f}/{h:.0f}">{extra}</div>')


def page(body: str, night: bool) -> str:
    bg, card, ink, muted, line = (('#2b3a55', '#1f2c3a', '#eef2e6', '#b8c4bd', '#3c4d60') if night else
                                  ('#cbd9b2', '#fffef9', '#33402f', '#66705e', '#e3e7d6'))
    return f'''<!doctype html><meta charset="utf-8"><style>
body{{margin:0;width:390px;height:844px;background:{bg};font:13px/1.45 system-ui,sans-serif;color:{ink};overflow:hidden;position:relative}}
.map{{position:absolute;inset:0;background:url(/files/far-lands-tract.svg) 40% 70%/1100px auto;filter:{'brightness(.55) saturate(.8)' if night else 'none'}}}
.sheet{{position:absolute;left:0;right:0;bottom:0;max-height:640px;background:{card};border-radius:20px 20px 0 0;box-shadow:0 -6px 20px #0003;padding:0 14px 16px;overflow:hidden}}
.head{{display:flex;justify-content:space-between;align-items:center;padding:14px 2px 10px;border-bottom:1px solid {line}}}
.eyebrow{{font-size:12px;letter-spacing:.09em;color:{muted};font-weight:700}} h2{{margin:2px 0 0;font-size:21px}}
.x{{width:40px;height:40px;border-radius:11px;background:{'#2c3a4e' if night else '#edf1e2'};display:grid;place-items:center;font-size:20px}}
.stage{{position:relative;width:100%;margin:12px 0 0;border-radius:14px;background-image:url(/files/far-lands-tract.svg);background-repeat:no-repeat;max-height:210px;overflow:hidden;{'filter:brightness(.7) saturate(.85);' if night else ''}}}
.stage.short{{max-height:150px}} .stage.short .who{{width:72px;height:108px}} .who{{position:absolute;right:8%;bottom:4%;width:92px;height:138px}} .who svg{{width:100%;height:100%}}
.says{{margin:10px 0 0;padding:10px 12px;border-radius:12px;background:{'#2c3a4e' if night else '#fff6dc'};font-style:italic;font-size:14px}}
.says b{{display:block;font-style:normal;font-size:12px;color:{muted};margin-bottom:2px}}
.btn{{display:block;width:100%;min-height:44px;margin-top:12px;border:0;border-radius:10px;background:#5f8a5a;color:#fffcec;font:650 13px system-ui}}
.btn.second{{background:{'#2c3a4e' if night else '#eaf0de'};color:{'#cfe0c6' if night else '#52704c'}}}
.gift{{display:flex;gap:10px;margin-top:12px}} .gift>div{{flex:1;border:1px solid {line};border-radius:12px;padding:8px;text-align:center;font-size:12px}}
.parch{{width:100%;border-radius:4px;background-color:#efe2bf;background-image:url(/files/far-lands.svg);background-repeat:no-repeat;filter:sepia(.85) contrast(.9) brightness(1.04);box-shadow:inset 0 0 0 2px #d8c393,0 2px 4px #0002;transform:rotate(-2deg)}}
.gift img{{width:100%;max-width:150px;margin:-10px 0 -14px}} .gift b{{display:block;margin-top:4px}}
.grid{{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:12px}}
.slot{{border-radius:6px;padding:4px;text-align:center;font-size:11px}} .slot .parch{{transform:none}}
.slot.empty .parch{{background-image:none;filter:none;opacity:{'.25' if night else '.5'}}}
.slot.empty{{color:{muted}}}
.badge{{position:absolute;left:10px;top:10px;background:#f3d79f;color:#5a4424;border-radius:10px;padding:3px 9px;font:800 12px system-ui;box-shadow:0 2px 5px #0003}}
</style><div class="map"></div><div class="sheet">{body}</div>'''


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    items = harness.run('keepsakes_sheet.js', {'items': True}, viewport=(400, 300))
    gid = 'flood_meadows'
    guide = LANDS['guides']['figures'][gid]
    head = lambda eyebrow, title: f'<div class="head"><div><div class="eyebrow">{eyebrow}</div><h2>{title}</h2></div><div class="x">×</div></div>'
    stage = piece(gid, 'stage', f'<div class="who">{guide}</div><span class="badge">Глава 1 из 4</span>')
    ch1 = (head('КАРТА ЗВЕЗДОЧЁТА', 'Заливные луга') + stage +
           '<p class="says"><b>Цапля Варвара</b>«Ёж в шляпе с полями? Был такой. Сидел на моём бугре ночами и считал звёзды вслух — '
           'сбивал меня со счёта прутьев. Звал себя Аверьяном, звездочётом со старой обсерватории».</p>'
           '<button class="btn">Дальше</button>')
    stage4 = piece(gid, 'stage short', f'<div class="who">{guide}</div><span class="badge">Глава 4 из 4</span>')
    img = 'data:image/png;base64,' + base64.b64encode(items['ks_basket']).decode()
    ch4 = (head('КАРТА ЗВЕЗДОЧЁТА', 'Заливные луга') + stage4 +
           '<p class="says"><b>Цапля Варвара</b>«Перед уходом он оставил свёрток: "Отдай тому, кто придёт сюда не на один день". '
           'Ты, похоже, пришёл не на один. Держи лист. И корзину в придачу — с ней по лугу ходить веселее».</p>'
           f'<div class="gift"><div>{piece(gid, "parch")}<b>Лист карты · Река и луга</b>1 из 8</div>'
           f'<div><img src="{img}" alt=""><b>Корзина Варвары</b>памятная вещь</div></div>'
           '<button class="btn">Поставить корзину на ферму</button>')
    have = {'flood_meadows', 'steppe_kurgan', 'stone_quarry'}
    slots = ''.join(f'<div class="slot{"" if lid in have else " empty"}">{piece(lid, "parch")}'
                    f'{html.escape(SHEETS[lid]) if lid in have else html.escape(LANDS["lands"][lid]["name"])}</div>' for lid in SHEETS)
    journal = (head('СТАРАЯ ОБСЕРВАТОРИЯ', 'Карта звездочёта') +
               '<p class="says"><b>Летучая мышь Луня</b>«Восемь листов — восемь земель. Один у меня, семь у тех, кто приютил учителя».</p>'
               f'<div class="grid">{slots}</div><p style="margin:10px 2px 0">Собрано 3 из 8. Главы можно перечитать в листе каждой земли.</p>'
               '<button class="btn second">Перечитать главы</button>')
    for name, body in (('chapter-1', ch1), ('chapter-4', ch4), ('journal', journal)):
        for night in (False, True):
            path = OUT / f'{name}-{"night" if night else "day"}.png'
            harness.screenshot(page(body, night), path, (390, 844), mounts={'/files/': STATIC})
            print(path)


if __name__ == '__main__':
    main()
