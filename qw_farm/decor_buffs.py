"""Decor buffs (owner 2026-12-17: «все красивости бесполезны» — every decor gets its own, unique buff).

Each decor piece helps ONE kind of neighbour that fits its theme: the scarecrow guards the corn, the toy mill turns the mill,
the birdbath waters the hens. A buff works on the objects whose cells lie within ``radius`` cells of the decor (Chebyshev
distance between the rectangles), and only while the decor stands there when the work STARTS: a bed is sped up at planting,
a workshop recipe when it is queued, an animal batch when it is fed, a tree when its next fruit cycle begins. The same buff
never stacks: two copies of a cheap flowerbed help a bed as much as one.

Two verbs:
* ``speed`` — the work takes ``pct`` percent less time;
* ``yield`` — a ``pct`` percent chance of one more piece (a bed's harvest, a tree's fruit, the first good of an animal batch),
  rolled from the farm, the object and the start time, so a repeated command never re-rolls.

Strength follows the decor's price (``rank``): a 35-coin flowerbed 5 %, the shop tiers 8-20 %, decor earned in the game
(curios, keepsakes, land-fest gifts, festival goods, rewards, statues, tapestries) 10 %. Radius 1, from rank 3 radius 2.
"""
from __future__ import annotations

import hashlib
from typing import Any

from .catalog import BUILDINGS, CROPS, TREES, ANIMALS

PCT = {0: 5, 1: 8, 2: 10, 3: 12, 4: 15, 5: 20}
RADIUS = {0: 1, 1: 1, 2: 1, 3: 2, 4: 2, 5: 2}
EARNED = ('secret', 'curio', 'keepsake', 'land_fest', 'festival', 'reward', 'shop', 'statue', 'tapestry')
EARNED_RANK = 2

# Bed crop groups: name, crops. A crop may sit in two groups (saffron is a flower and a spice).
GROUPS = {
    'grains': ('зерновые', ('wheat', 'oat', 'rye', 'rice', 'buckwheat', 'barley', 'millet', 'corn')),
    'roots': ('корнеплоды', ('carrot', 'beet', 'potato', 'turnip', 'ginger', 'celery', 'garlic', 'leek')),
    'greens': ('капуста и зелень', ('cabbage', 'broccoli', 'kohlrabi', 'asparagus', 'artichoke')),
    'veg': ('огурцы, томаты и тыквы', ('cucumber', 'tomato', 'pepper', 'eggplant', 'zucchini', 'pumpkin', 'giant_pumpkin')),
    'melons': ('арбузы и дыни', ('watermelon', 'melon')),
    'berries': ('ягоды', ('strawberry', 'raspberry', 'blueberry', 'cranberry', 'currant', 'gooseberry', 'rosehip',
                          'sea_buckthorn', 'viburnum', 'grape')),
    'herbs': ('травы', ('basil', 'mint', 'lavender', 'chamomile', 'hops', 'ginseng')),
    'flowers': ('цветы', ('sunflower', 'poppy', 'chamomile', 'lavender', 'saffron')),
    'legumes': ('бобовые', ('peas', 'beans', 'chickpea', 'clover')),
    'fiber': ('лён, вайда и марена', ('flax', 'woad', 'madder_root')),
    'spices': ('пряности', ('pepper', 'garlic', 'ginger', 'saffron', 'basil')),
}

# decor -> (verb, target). Targets: ('group', g), ('crop', id), ('beds', ''), ('tree', species), ('trees', ''),
# ('workshop', building), ('animal', house building).
TABLE = {
    'flowerbed': ('speed', ('group', 'flowers')),
    'bench': ('speed', ('workshop', 'kitchen')),
    'lantern': ('speed', ('workshop', 'bakery')),
    'scarecrow': ('speed', ('crop', 'corn')),
    'garage': ('speed', ('workshop', 'feedmill')),
    'basket': ('yield', ('group', 'berries')),
    'alchemist_table': ('speed', ('workshop', 'soapery')),
    'night_lantern': ('speed', ('workshop', 'smokehouse')),
    'elements_stone': ('speed', ('workshop', 'compost_heap')),
    'detective_scarecrow': ('speed', ('animal', 'pigsty')),
    'birdhouse': ('speed', ('tree', 'cherry')),
    'dc_birdbath': ('speed', ('animal', 'coop')),
    'dc_hedge': ('speed', ('group', 'berries')),
    'dc_flowercart': ('yield', ('group', 'flowers')),
    'dc_fountain': ('speed', ('group', 'greens')),
    'dc_gazebo': ('speed', ('workshop', 'teahouse')),
    'dc_toy_mill': ('speed', ('workshop', 'mill')),
    'dc_lily_pond': ('speed', ('animal', 'duckpond')),
    'dc_pergola': ('speed', ('crop', 'grape')),
    'dc_garden_clock': ('speed', ('workshop', 'cellar')),
    'dc_well': ('speed', ('group', 'veg')),
    'dc_weathervane': ('speed', ('group', 'grains')),
    'dc_obelisk': ('speed', ('workshop', 'dyeworks')),
    'dc_crystal_house': ('speed', ('group', 'herbs')),
    'dc_carousel': ('speed', ('animal', 'alpaca_pen')),
    'dc_flower_arch': ('speed', ('tree', 'apple')),
    'dc_swing': ('speed', ('animal', 'goatshed')),
    'tr_bronze_ear': ('yield', ('crop', 'wheat')),
    'dc_golden_scarecrow': ('speed', ('beds', '')),
    'dc_harvest_monument': ('yield', ('beds', '')),
    'dc_aurora_tree': ('speed', ('trees', '')),
    'tr_gold_sickle': ('yield', ('trees', '')),
    'tr_silver_plough': ('speed', ('group', 'roots')),
    'tr_gold_sheaf': ('yield', ('group', 'grains')),
    'fd_garland': ('speed', ('workshop', 'confectionery')),
    'fd_pinwheel': ('speed', ('workshop', 'spinnery')),
    'fd_cup': ('speed', ('animal', 'cattle_barn')),
    'fd_banner': ('speed', ('workshop', 'weavery')),
    'curio_overseas_0': ('speed', ('workshop', 'coffee_roastery')),
    'curio_overseas_1': ('speed', ('tree', 'pomegranate')),
    'curio_overseas_2': ('speed', ('workshop', 'tea_factory')),
    'curio_overseas_3': ('speed', ('workshop', 'dryer')),
    'curio_fair_0': ('speed', ('workshop', 'loom')),
    'curio_fair_1': ('speed', ('animal', 'rabbit_hutch')),
    'curio_fair_2': ('speed', ('animal', 'goose_house')),
    'curio_fair_3': ('speed', ('workshop', 'tailor')),
    'curio_road_0': ('speed', ('tree', 'peach')),
    'curio_road_1': ('speed', ('animal', 'ostrich_farm')),
    'curio_road_2': ('speed', ('animal', 'turkey_yard')),
    'curio_road_3': ('speed', ('tree', 'plum')),
    'curio_stars_0': ('speed', ('animal', 'peacock_aviary')),
    'curio_stars_1': ('speed', ('animal', 'silk_house')),
    'curio_stars_2': ('speed', ('workshop', 'energy_shop')),
    'curio_stars_3': ('speed', ('animal', 'pheasantry')),
    'curio_tea_0': ('speed', ('workshop', 'creamery')),
    'curio_tea_1': ('speed', ('workshop', 'syrupery')),
    'curio_tea_2': ('yield', ('animal', 'duckpond')),
    'curio_tea_3': ('speed', ('workshop', 'noodle_shop')),
    'ks_basket': ('speed', ('workshop', 'cannery')),
    'ks_stone_baba': ('speed', ('animal', 'cowshed')),
    'ks_star_stone': ('speed', ('tree', 'apricot')),
    'ks_kumgan': ('speed', ('workshop', 'juicery')),
    'ks_anchor': ('speed', ('animal', 'swan_lake')),
    'ks_yak_bell': ('speed', ('animal', 'yak_pen')),
    'ks_tuesok': ('speed', ('workshop', 'oil_press')),
    'ks_sundial': ('speed', ('group', 'melons')),
    'ks_globe': ('speed', ('tree', 'pear')),
    'owl_statue': ('speed', ('group', 'legumes')),
    'dog_statue': ('speed', ('animal', 'sheepfold')),
    'bear_statue': ('speed', ('animal', 'apiary')),
    'golden_peacock': ('yield', ('animal', 'peacock_aviary')),
    'golden_fountain': ('speed', ('group', 'fiber')),
    'lf_telescope': ('speed', ('animal', 'quail_house')),
    'lf_planter': ('yield', ('group', 'greens')),
    'lf_wreath': ('yield', ('group', 'herbs')),
    'lf_lifebuoy': ('yield', ('group', 'melons')),
    'lf_spice_chest': ('speed', ('group', 'spices')),
    'lf_cheese': ('speed', ('workshop', 'dairy')),
    'lf_pouf': ('speed', ('animal', 'angora_pen')),
    'lf_cedar': ('yield', ('crop', 'cranberry')),
    'fest_ny_fir': ('yield', ('tree', 'apple')),              # apples were the first toys of the fir
    'fest_ny_snowman': ('yield', ('crop', 'carrot')),         # the nose
    'fest_ny_sleigh': ('yield', ('animal', 'cowshed')),       # hay for the winter road
    'fest_ny_ball': ('yield', ('tree', 'pomegranate')),       # an overseas wonder
    'fest_ny_krampus_bell': ('yield', ('animal', 'goatshed')),
    'fest_ny_santa_sack': ('yield', ('crop', 'potato')),
    'fest_ny_santa_visit': ('yield', ('animal', 'apiary')),   # honey for their tea
    'fest_ny_year_toy': ('yield', ('tree', 'cherry')),
    'fest_posid_tower': ('yield', ('crop', 'raspberry')),     # the berries of the pie
    'tapestry_meadow': ('yield', ('group', 'fiber')),
    'tapestry_lands': ('yield', ('animal', 'sheepfold')),
}

ANIMAL_BY_HOUSE = {a['building']: a for a in ANIMALS.values()}


def rank(decor):
    b = BUILDINGS[decor]
    if any(b.get(flag) for flag in EARNED):
        return EARNED_RANK
    if b.get('tier'):
        return b['tier']
    cost = b['cost']
    return 5 if cost >= 380000 else 4 if cost >= 150000 else 3 if cost >= 40000 else 2 if cost >= 8000 else 1 if cost >= 1000 else 0


def target_label(target):
    kind, key = target
    if kind == 'group':
        return GROUPS[key][0]
    if kind == 'crop':
        return CROPS[key]['name'].lower()
    if kind == 'beds':
        return 'все грядки'
    if kind == 'tree':
        return TREES[key]['name'].lower()
    if kind == 'trees':
        return 'все деревья'
    if kind == 'workshop':
        return BUILDINGS[key]['name']
    return ANIMAL_BY_HOUSE[key]['name'].lower()


def text(verb, target, pct, radius):
    kind = target[0]
    label = target_label(target)
    if verb == 'speed':
        head = ('Работа быстрее' if kind == 'workshop' else 'Продукция быстрее' if kind == 'animal'
                else 'Плоды быстрее' if kind in ('tree', 'trees') else 'Рост быстрее')
        line = f'{head} на {pct} %: {label}'
    else:
        what = 'к продукции' if kind == 'animal' else 'плод' if kind in ('tree', 'trees') else 'к урожаю'
        line = f'Шанс {pct} % на +1 {what}: {label}'
    return line + (' — рядом, до 1 клетки' if radius == 1 else f' — рядом, до {radius} клеток')


def buff(decor) -> dict[str, Any] | None:
    """The public buff of a decor type, or None."""
    if decor not in TABLE:
        return None
    verb, target = TABLE[decor]
    r = rank(decor)
    pct, radius = PCT[r], RADIUS[r]
    label = target_label(target)
    short = f'−{pct} % времени: {label}' if verb == 'speed' else f'+1 с шансом {pct} %: {label}'
    crops = sorted(GROUPS[target[1]][1]) if target[0] == 'group' else [target[1]] if target[0] == 'crop' else []
    return dict(verb=verb, kind=target[0], target=target[1], pct=pct, radius=radius, text=text(verb, target, pct, radius),
                short=short, crops=crops)


BUFFS: dict[str, Any] = {d: buff(d) for d in TABLE}


def keys_of(obj):
    """The targets an object is: a planted bed -> its crop and groups, a tree -> its species, a workshop, an animal house."""
    typ = obj.get('type')
    if typ == 'plot':
        crop = (obj.get('crop') or {}).get('id')
        return crop_keys(crop) if crop else set()
    if typ == 'tree':
        return {('tree', obj.get('species')), ('trees', '')}
    if typ in ANIMAL_BY_HOUSE:
        return {('animal', typ)}
    return {('workshop', typ)}


def crop_keys(crop):
    keys = {('crop', crop), ('beds', '')}
    keys.update(('group', g) for g, (_, crops) in GROUPS.items() if crop in crops)
    return keys


def _gap(a, b):
    dx = max(0, a['x'] - (b['x'] + b['w'] - 1), b['x'] - (a['x'] + a['w'] - 1))
    dy = max(0, a['y'] - (b['y'] + b['h'] - 1), b['y'] - (a['y'] + a['h'] - 1))
    return max(dx, dy)


def best(farm, obj, verb, keys):
    """The strongest ``verb`` buff in percent that the decor around ``obj`` gives to any of ``keys`` (0 = none)."""
    top = 0
    for d in farm.get('objects', ()):
        b = BUFFS.get(d.get('type'))
        if b and b['verb'] == verb and b['pct'] > top and (b['kind'], b['target']) in keys and d is not obj \
                and _gap(d, obj) <= b['radius']:
            top = b['pct']
    return top


def faster(farm, obj, seconds, keys):
    """``seconds`` shortened by the speed buff around ``obj`` (at least 1 s)."""
    pct = best(farm, obj, 'speed', keys)
    return max(1, seconds * (100 - pct) / 100) if pct else seconds


def extra(farm, obj, keys, salt):
    """1 when the yield buff around ``obj`` hits for this start (``salt``: the start time and the like), else 0."""
    pct = best(farm, obj, 'yield', keys)
    if not pct:
        return 0
    h = int(hashlib.sha256(f'{farm.get("id")}:{obj.get("id")}:{salt}:decor'.encode()).hexdigest()[:8], 16) % 100
    return 1 if h < pct else 0


def validate():
    decor = {k for k, b in BUILDINGS.items() if b.get('decor') and not b.get('ground')}
    assert set(TABLE) == decor, sorted(decor ^ set(TABLE))
    assert len(set(TABLE.values())) == len(TABLE), 'every decor has its own buff'
    for verb, (kind, key) in TABLE.values():
        assert verb in ('speed', 'yield')
        assert (kind == 'group' and key in GROUPS or kind == 'crop' and key in CROPS or kind in ('beds', 'trees') and key == ''
                or kind == 'tree' and key in TREES or kind == 'animal' and key in ANIMAL_BY_HOUSE
                or kind == 'workshop' and key in BUILDINGS and not BUILDINGS[key].get('decor')), (kind, key)
    assert all(c in CROPS for _, crops in GROUPS.values() for c in crops)
    return len(TABLE)
