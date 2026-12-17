"""Decor buffs (owner 2026-12-17): every decor has its own buff on its neighbours."""
from itertools import count

from qw_farm import decor_buffs as db, orchard
from qw_farm.catalog import BUILDINGS, CROPS, RECIPES, LEVELS, ANIMALS, TREE_CYCLE, public_catalog
from qw_farm.domain import new_farm
from qw_farm.expansion import upgrade_state, plant, make_job, start_feed

seq = count(1)
T0 = 1_800_000_000


def farm():
    f = upgrade_state(new_farm('00000000-0000-4000-8000-0000000002%02d' % next(seq), 'Декор', T0))
    f.update(xp=LEVELS[49], coins=10 ** 7, starter_credit=0)
    return f


def put(f, typ, x, y, w=1, h=1, **extra):
    obj = dict(id=f'{typ}-{x}-{y}', type=typ, x=x, y=y, w=w, h=h, revision=0, level=1, jobs=[], animal=None, animal_job=None, crop=None)
    obj.update(extra)
    f['objects'].append(obj)
    return obj


def bed(f, x, y):
    return put(f, 'plot', x, y)


def grow_time(f, obj, crop='sunflower'):
    obj['crop'] = None
    plant(f, obj, CROPS[crop], T0, 1)
    return obj['crop']['ready_at'] - T0


def test_every_decor_has_its_own_buff_and_the_catalog_sends_them():
    assert db.validate() == len(db.TABLE)
    decor = {k for k, b in BUILDINGS.items() if b.get('decor') and not b.get('ground')}
    assert set(db.BUFFS) == decor
    assert len({(b['verb'], b['kind'], b['target']) for b in db.BUFFS.values()}) == len(decor)
    cat: dict = public_catalog()['decor_buffs']
    assert cat['flowerbed']['text'] == 'Рост быстрее на 5 %: цветы — рядом, до 1 клетки'
    assert cat['dc_golden_scarecrow']['pct'] == 20 and cat['dc_golden_scarecrow']['radius'] == 2
    assert cat['ks_sundial']['pct'] == 10                          # earned decor: rank 2


def test_strength_follows_the_price_and_earned_decor_is_rank_two():
    assert db.rank('flowerbed') == 0 and db.rank('dc_birdbath') == 1 and db.rank('dc_aurora_tree') == 5
    assert db.rank('dc_well') == 3 and db.rank('tr_gold_sheaf') == 5 and db.rank('owl_statue') == 2 and db.rank('curio_tea_0') == 2


def test_a_flower_bed_next_to_a_flowerbed_grows_faster_and_only_within_the_radius():
    f = farm()
    base = grow_time(f, bed(f, 2, 2))
    put(f, 'flowerbed', 4, 4)
    near, far = bed(f, 5, 5), bed(f, 6, 6)
    assert grow_time(f, near) == base * 95 // 100
    assert grow_time(f, far) == base
    assert grow_time(f, near, 'wheat') == grow_time(f, far, 'wheat')     # wheat is not a flower
    put(f, 'flowerbed', 6, 5)                                            # a second copy does not stack
    assert grow_time(f, near) == base * 95 // 100


def test_the_strongest_buff_wins_for_every_bed():
    f = farm()
    base = grow_time(f, bed(f, 2, 2))
    put(f, 'flowerbed', 10, 10)
    put(f, 'dc_golden_scarecrow', 13, 10)
    b = bed(f, 11, 10)                                                   # next to both
    assert grow_time(f, b) == base * 80 // 100


def test_a_workshop_and_its_artisan_queue_faster_next_to_its_decor():
    f = farm()
    kitchen = put(f, 'kitchen', 2, 2, 2, 2)
    recipe = next(r for r in RECIPES.values() if r['building'] == 'kitchen')
    plain = make_job(kitchen, recipe, T0, 1, 'a', f)['seconds']
    put(f, 'bench', 4, 2)
    assert make_job(kitchen, recipe, T0, 1, 'b', f)['seconds'] < plain
    assert make_job(kitchen, recipe, T0, 1, 'c', site=f)['seconds'] < plain     # an artisan: decor yes, no upkeep stretch
    assert make_job(kitchen, recipe, T0, 1, 'd')['seconds'] == plain            # no farm known: nothing changes


def test_an_animal_house_and_a_tree_next_to_their_decor():
    f = farm()
    coop = put(f, 'coop', 2, 2, 2, 2, animal='chicken')
    spec = ANIMALS['chicken']
    f['inventory'].update({k: 100 for k in spec['inputs']}, feed=100)
    start_feed(f, coop, T0, 1)
    plain = coop['animal_job']['ready_at'] - T0
    put(f, 'dc_birdbath', 1, 2)
    start_feed(f, coop, T0, 1)
    assert coop['animal_job']['ready_at'] - T0 < plain
    tree = put(f, 'tree', 8, 8, species='cherry', harvests=1, planted_at=T0)
    plain_tree = orchard.new_cycle(f, tree, T0)['ready_at'] - T0
    put(f, 'birdhouse', 9, 8)
    assert orchard.new_cycle(f, tree, T0)['ready_at'] - T0 < plain_tree
    assert plain_tree == TREE_CYCLE or plain_tree <= TREE_CYCLE * 2


def test_a_yield_buff_hits_about_as_often_as_its_percent_and_never_re_rolls():
    f = farm()
    put(f, 'dc_harvest_monument', 10, 10, 2, 2)                           # +1 with 20 %, radius 2, every bed
    b = bed(f, 12, 12)
    hits = 0
    for i in range(400):
        b['crop'] = None
        plant(f, b, CROPS['wheat'], T0 + i, 1)
        hits += b['crop']['yield_qty'] - CROPS['wheat']['yield_qty']
    assert 50 <= hits <= 110, hits
    b['crop'] = None
    plant(f, b, CROPS['wheat'], T0 + 7, 1)
    first = b['crop']['yield_qty']
    b['crop'] = None
    plant(f, b, CROPS['wheat'], T0 + 7, 1)
    assert b['crop']['yield_qty'] == first


def test_client_module_matches_the_server_gap():
    from pathlib import Path
    js = Path(__file__).resolve().parents[1].joinpath('qw_farm', 'static', 'decor_buffs.js').read_text(encoding='utf-8')
    assert 'export function reached' in js and 'Math.max(dx,dy)' in js
