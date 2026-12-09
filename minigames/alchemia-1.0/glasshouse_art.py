"""Illustrations for the glasshouse riddles: double glazing, hotbed, winter dome.

Executed by build_art.py with its globals (path, ellipse, leaf, flower, star, ...).
"""


def _flake(x, y, r=5, c='#c5e0d1'):
    d = r * .8
    return line(f'M{x - r} {y}H{x + r}M{x} {y - r}V{y + r}M{x - d} {y - d}L{x + d} {y + d}M{x + d} {y - d}L{x - d} {y + d}', c, 1.8)


def _sprout(x, y, sc=1):
    return group(line('M0 0V-14', '#6f9152', 3) + leaf(0, -12, .34, -48) + leaf(0, -14, .3, 44), f'translate({x} {y}) scale({sc})')


def _double_glazing():
    # a cut through a window: frost outside, two panes with a still layer of air, warmth inside
    frame = rect(30, 12, 60, 9, 'url(#wood)', 3) + rect(30, 101, 60, 9, 'url(#wood)', 3)
    panes = rect(38, 19, 10, 84, 'url(#glass)', 3, '#d6eee2') + rect(72, 19, 10, 84, 'url(#glass)', 3, '#d6eee2')
    panes += line('M43 26V96M77 26V96', '#eef7d9', 1.4)
    frost = line('M38 34L44 40M38 52L45 46M38 70L44 76M38 88L45 82', '#e3efe1', 1.6)
    air = line('M53 40Q60 33 67 40M53 61Q60 54 67 61M53 82Q60 75 67 82', '#cfe3da', 2.2)
    cold = _flake(18, 38, 6) + _flake(22, 72, 5) + _flake(14, 96, 4)
    warm = circle(102, 50, 9, 'url(#flame)') + star(102, 50, 13, '#f5d595', 8) + line('M94 80Q100 74 106 80', '#e7b98a', 2.5)
    return frame + panes + frost + air + cold + warm


def _hotbed():
    snow = ellipse(60, 98, 52, 10, '#e2e8d7') + _flake(14, 36, 5) + _flake(106, 30, 5)
    mound = path('M12 94Q18 56 60 54Q102 56 108 94Z', 'url(#earth)', '#b5aa71', 1.2)
    rot = path('M26 92Q32 74 60 72Q88 74 94 92Z', '#6e5a40')
    rot += circle(42, 84, 2.5, '#a58b53') + circle(58, 80, 2, '#c1a77d') + circle(74, 86, 2.5, '#a58b53') + circle(86, 88, 2, '#c1a77d')
    rot += line('M36 88Q46 82 52 88M66 82Q74 78 80 84', '#8b7350', 1.4)
    steam = line('M40 46Q32 36 40 26M60 42Q52 30 60 16M80 46Q88 36 80 26', '#c0d6cb', 4)
    return snow + mound + rot + steam + _sprout(48, 56, 1) + _sprout(72, 56, 1.1)


def _winter_dome():
    ground = ellipse(60, 98, 54, 10, '#e2e8d7')
    bed = ellipse(60, 92, 36, 7, 'url(#earth)')
    plants = group(flower('#e4a197'), 'translate(34 42) scale(.44)') + _sprout(42, 92, 1.1) + _sprout(78, 92, 1.2)
    dome = path('M16 96Q18 28 60 20Q102 28 104 96Z', 'url(#glass)', '#d5dfca', 3, opacity='.62')
    ribs = line('M60 20V96M39 27Q28 60 31 96M81 27Q92 60 89 96M20 70Q60 58 100 70M25 46Q60 36 95 46', '#eef7d9', 1.6)
    cap = path('M38 28Q60 14 82 28Q60 22 38 28Z', '#f3f6ea')
    cold = _flake(10, 26, 5) + _flake(110, 22, 5) + _flake(112, 62, 4) + _flake(8, 64, 4)
    return ground + bed + plants + dome + ribs + cap + cold


A['double_glazing'] = _double_glazing()
A['hotbed'] = _hotbed()
A['winter_dome'] = _winter_dome()


def _heat_stone():
    sun = circle(60, 24, 12, 'url(#gold)') + star(60, 24, 18, '#f8e3a6', 8)
    rays = line('M40 44Q44 50 40 56M60 44Q64 50 60 56M80 44Q84 50 80 56', '#e7b98a', 2.5)
    bed = ellipse(60, 96, 46, 10, 'url(#earth)') + _sprout(52, 92, .9) + _sprout(68, 92, 1)
    stones = ''.join(path(d, 'url(#stone)', '#d4d3b6', 1.2) for d in (
        'M14 98Q14 80 28 78Q40 80 40 96Q28 104 14 98Z', 'M80 96Q80 80 92 78Q106 80 106 98Q92 104 80 96Z',
        'M30 80Q32 68 42 68Q50 70 50 80Q40 86 30 80Z', 'M70 80Q72 68 80 68Q90 70 90 80Q80 86 70 80Z'))
    glow = line('M22 84Q27 78 32 84M88 84Q93 78 98 84', '#f2c98f', 2.2)
    return sun + rays + bed + stones + glow + _flake(10, 50, 4) + _flake(110, 46, 4)


A['heat_stone'] = _heat_stone()
