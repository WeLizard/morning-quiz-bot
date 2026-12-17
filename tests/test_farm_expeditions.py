"""Far expeditions, the dyer's notes, rare finds and the neighbours' «Южный караван» (FARM_DYEWORKS_AND_ENDGAME.md §3.3-3.5)."""
from copy import deepcopy
import json
from pathlib import Path

import pytest

from qw_farm import expeditions as ex, trip_games as tg, catalog as C
from qw_farm.catalog import LEVELS, ROUTES, ITEMS, RECIPES
from qw_farm.domain import FarmError, apply, new_farm, validate_state, reachable, orderable
from qw_farm.expansion import upgrade_state, settle

T0 = 1_800_000_000
seq = iter(range(1, 100000))
n = [0]


def farm(lv=40, coins=10 ** 6, name='Ферма'):
    f = upgrade_state(new_farm('00000000-0000-4000-8000-0000000001%02d' % next(seq), name, T0))
    f.update(xp=LEVELS[lv - 1], coins=coins, starter_credit=0)
    for item in ('bread', 'cheese', 'tea'):
        f['inventory'][item] = 60
    return f


def cmd(f, kind, data, at=T0, other=None):
    n[0] += 1
    return apply(f, other or f, kind, data, at, f'ex{n[0]:06d}')


def err(code, fn, *a, **k):
    with pytest.raises(FarmError) as e:
        fn(*a, **k)
    assert e.value.code == code, e.value.code


def neighbours(a, b):
    a['neighbors'][b['id']] = {'name': b['name'], 'status': 'accepted', 'accepted_at': T0}
    b['neighbors'][a['id']] = {'name': a['name'], 'status': 'accepted', 'accepted_at': T0}


def test_catalog_rules_of_expeditions():
    far = ex.expedition_routes()
    assert set(far) == {'flood_meadows', 'steppe_kurgan', 'stone_quarry', 'south_caravan', 'sea_coast', 'mountain_pasture', 'north_taiga', 'old_observatory'}
    for r in far.values():
        assert r['level'] >= 30 and 8 * 3600 <= r['seconds'] <= 24 * 3600 and set(r['inputs']) == {'bread', 'cheese', 'tea'}
        assert r['game'] == 'trek' and ITEMS[r['rare']]['kind'] == 'find' and r['cost'] > 0
    assert [r['id'] for r in far.values() if r.get('joint')] == ['south_caravan']
    # the dyeworks works from the expedition raw plants, the workshop law holds
    assert RECIPES['indigo']['inputs'] == {'woad': 4, 'mordant': 1}
    assert RECIPES['madder']['inputs'] == {'madder_root': 4, 'mordant': 1}
    assert RECIPES['saffron']['inputs'] == {'saffron_stigma': 2, 'mordant': 1}
    for rid in ('indigo', 'madder', 'saffron'):
        r = RECIPES[rid]
        gain = sum(ITEMS[k]['price'] * q for k, q in r['outputs'].items()) - sum(ITEMS[k]['price'] * q for k, q in r['inputs'].items())
        assert abs(gain - C._av(r['seconds'], 25)) <= 2, rid


def test_expedition_needs_level_provisions_and_a_free_place():
    f = farm(lv=29)
    err('locked', cmd, f, 'start_trip', dict(route='flood_meadows', guide=''))
    f = farm(lv=30)
    f['inventory']['cheese'] = 1
    with pytest.raises(FarmError):
        cmd(f, 'start_trip', dict(route='flood_meadows', guide=''))
    f['inventory']['cheese'] = 10
    coins = f['coins']
    cmd(f, 'start_trip', dict(route='flood_meadows', guide=''))
    trip = f['trips'][0]
    assert trip['kind'] == 'expedition' and trip['ready_at'] - T0 == 8 * 3600 and trip['game']['kind'] == 'trek'
    assert f['coins'] == coins - 400 and f['inventory']['cheese'] == 8
    assert trip['game']['plan']['w'] == 7 and len(trip['game']['plan']['springs']) == 2
    err('trip_active', cmd, f, 'start_trip', dict(route='flood_meadows', guide=''))
    validate_state(f)


def test_guide_shortens_the_expedition_and_has_no_game():
    f = farm()
    f['helpers']['hedgehog'] = {}
    cmd(f, 'start_trip', dict(route='steppe_kurgan', guide='hedgehog'))
    trip = f['trips'][0]
    assert trip['ready_at'] - T0 == int(12 * 3600 * .8) and 'game' not in trip and trip['outputs'] == ROUTES['steppe_kurgan']['outputs']


def test_the_caravan_is_never_started_alone():
    f = farm()
    err('joint_route', cmd, f, 'start_trip', dict(route='south_caravan', guide=''))


def collect_expedition(f, route='flood_meadows', at=T0):
    cmd(f, 'start_trip', dict(route=route, guide=''), at)
    trip = f['trips'][-1]
    cmd(f, 'collect_trip', dict(trip=trip['id']), trip['ready_at'])
    return trip


def test_collect_gives_the_haul_xp_and_counts():
    f = farm()
    xp, woad = f['xp'], f['inventory'].get('woad', 0)
    collect_expedition(f)
    assert f['inventory']['woad'] == woad + 12 and f['xp'] > xp
    assert f['expeditions']['trips'] == {'flood_meadows': 1}
    assert f['stats']['forages'] == 0
    validate_state(f)


def test_notes_come_in_order_with_a_guarantee():
    """The pity counter guarantees a note on the 4th dry expedition; all four notes come in order and then stop."""
    f = farm(coins=10 ** 8)
    f['inventory'].update(bread=10 ** 4, cheese=10 ** 4, tea=10 ** 4)
    gaps, dry = [], 0
    at = T0
    while len(f['expeditions']['notes'] if 'expeditions' in f else []) < 4:
        before = len(f.get('expeditions', {}).get('notes', []))
        collect_expedition(f, at=at)
        at += 9 * 3600
        dry += 1
        if len(f['expeditions']['notes']) > before:
            gaps.append(dry)
            dry = 0
        assert dry < ex.NOTE_PITY
    assert f['expeditions']['notes'] == list(ex.NOTE_IDS) and all(1 <= g <= ex.NOTE_PITY for g in gaps)
    total = sum(f['expeditions']['trips'].values())
    collect_expedition(f, at=at)
    assert f['expeditions']['notes'] == list(ex.NOTE_IDS) and f['expeditions']['dry'] == 0
    view = ex.public(f, at)
    assert [x['id'] for x in view['notes']] == list(ex.NOTE_IDS) and view['total'] == total + 1
    validate_state(f)


def test_only_found_notes_are_projected():
    f = farm()
    f['expeditions'] = dict(ex.blank(), notes=['dyers_1'], dry=2)
    view = ex.public(f, T0)
    assert [x['title'] for x in view['notes']] == ['Записка первая. Замок для цвета']
    assert 'Нити полудня' not in json.dumps(view, ensure_ascii=False)


def test_note_verses_equal_the_alchemy_campaign():
    data = json.loads(Path('minigames/alchemia-1.0/data.json').read_text(encoding='utf-8'))
    camp = next(c for c in data['campaigns'] if c['id'] == 'paths_camp_dyers')
    assert [(s['id'], s['title'], s['brief']) for s in camp['stages']] == list(ex.NOTES)


def test_rare_finds_are_deterministic_and_more_likely_after_a_good_trek():
    f = farm()
    trip = dict(id='t1', route='flood_meadows', game=dict(state='done', score=1000))
    assert ex.rare_chance(trip) == ex.RARE_BASE + ex.RARE_PLAY
    assert ex.rare_chance(dict(trip, game=dict(state='open', score=0))) == ex.RARE_BASE
    assert ex.roll(f, trip, 'rare') == ex.roll(f, trip, 'rare')
    found = 0
    at = T0
    f['inventory'].update(bread=10 ** 4, cheese=10 ** 4, tea=10 ** 4)
    f['coins'] = 10 ** 8
    for _ in range(60):
        collect_expedition(f, 'steppe_kurgan', at)
        at += 13 * 3600
    found = f['inventory'].get('kurgan_bead', 0)
    assert found == f['expeditions']['finds'].get('kurgan_bead', 0) and 1 <= found <= 20


def test_trek_plan_and_score_rules():
    plan, moves = tg.make_forage_plan('seed1', ROUTES['flood_meadows'], with_path=True, trek=True)
    assert plan['w'] == plan['h'] == 7 and plan['budget'] == 18 and len(plan['traps']) == 4 and len(plan['springs']) == 2
    assert tg.forage_score(plan, moves) == 1000
    assert not set(plan['springs']) & set(plan['traps']) and str(plan['start']) not in plan['items']
    # a spring gives three steps back: a walk longer than the budget is legal only through a spring
    sp = {'w': 3, 'h': 1, 'start': 0, 'budget': 2, 'items': {'2': 'woad'}, 'traps': [], 'gold': 1, 'springs': [1], 'spring_gain': 3}
    assert tg.forage_score(sp, 'RRLLR') == 1000
    assert tg.forage_score(dict(sp, springs=[]), 'RRL') is None
    assert tg.forage_score(sp, 'RRLLRLR') is None     # 2 + 3 = 5 steps at most


def test_trek_game_is_played_once_for_a_bonus():
    f = farm()
    cmd(f, 'start_trip', dict(route='flood_meadows', guide=''))
    trip = f['trips'][0]
    _, moves = tg.make_forage_plan(trip['game']['seed'], ROUTES['flood_meadows'], with_path=True, trek=True)
    cmd(f, 'trip_play', dict(trip=trip['id'], log=moves), T0 + 60)
    assert trip['game']['state'] == 'done' and trip['game']['q'] == 1250
    assert tg.final_outputs(trip)['woad'] == 15
    validate_state(f)


# ---------------------------------------------------------------------------------------------- the neighbours' caravan
def pair(lv=40):
    a, b = farm(lv, name='Лесная'), farm(lv, name='Речная')
    neighbours(a, b)
    return a, b


def test_caravan_invite_join_and_split():
    a, b = pair()
    route = ROUTES['south_caravan']
    coins_a, coins_b = a['coins'], b['coins']
    cmd(a, 'caravan_invite', {}, other=b)
    assert a['coins'] == coins_a - route['cost'] // 2 and a['inventory']['bread'] == 60 - route['inputs']['bread'] // 2
    assert a['caravan_invite']['role'] == 'lead' and b['caravan_invite']['role'] == 'guest'
    err('caravan_pending', cmd, a, 'caravan_invite', {}, other=b)
    cmd(b, 'caravan_join', {}, T0 + 100, other=a)
    assert 'caravan_invite' not in a and 'caravan_invite' not in b
    assert b['coins'] == coins_b - route['cost'] // 2
    ta, tb = a['trips'][0], b['trips'][0]
    assert ta['route'] == tb['route'] == 'south_caravan' and ta['partner'] == b['id'] and tb['partner'] == a['id']
    assert ta['outputs'] == tb['outputs'] == {'saffron_stigma': 4}
    assert ta['game']['kind'] == tb['game']['kind'] == 'trek' and ta['game']['seed'] != tb['game']['seed']
    assert ta['ready_at'] - ta['started_at'] == 24 * 3600
    # the caravan does not take the player's own place: a solo forest trip still fits
    a['inventory']['carrot'] = 5
    cmd(a, 'start_trip', dict(route='mushroom_wood', guide=''), T0 + 200)
    assert len(a['trips']) == 2
    cmd(b, 'collect_trip', dict(trip=tb['id']), tb['ready_at'])
    assert b['inventory']['saffron_stigma'] == 4 and b['expeditions']['trips'] == {'south_caravan': 1}
    validate_state(a)
    validate_state(b)


def test_caravan_needs_neighbours_level_and_free_places():
    a, b = farm(), farm()
    err('not_neighbor', cmd, a, 'caravan_invite', {}, other=b)
    a, b = pair(lv=33)
    err('locked', cmd, a, 'caravan_invite', {}, other=b)
    a, b = pair()
    cmd(a, 'caravan_invite', {}, other=b)
    b['helpers']['hedgehog'] = {}
    b['helpers']['squirrel'] = {}
    cmd(b, 'start_trip', dict(route='flood_meadows', guide='hedgehog'))
    cmd(b, 'start_trip', dict(route='flood_meadows', guide='squirrel'))
    err('trip_limit', cmd, b, 'caravan_join', {}, other=a)
    c = farm()
    neighbours(a, c)
    err('caravan_pending', cmd, a, 'caravan_invite', {}, other=c)


def test_caravan_cancel_by_either_side_returns_the_half():
    for canceller in ('lead', 'guest'):
        a, b = pair()
        coins, bread = a['coins'], a['inventory']['bread']
        cmd(a, 'caravan_invite', {}, other=b)
        if canceller == 'lead':
            cmd(a, 'caravan_cancel', {}, other=b)
        else:
            cmd(b, 'caravan_cancel', {}, other=a)
        assert a['coins'] == coins and a['inventory']['bread'] == bread and 'caravan_invite' not in a and 'caravan_invite' not in b
        err('no_caravan', cmd, b, 'caravan_join', {}, other=a)


def test_lapsed_invitation_refunds_on_settle_of_each_farm():
    a, b = pair()
    coins = a['coins']
    cmd(a, 'caravan_invite', {}, other=b)
    later = T0 + ex.INVITE_SECONDS + 1
    err('no_caravan', cmd, b, 'caravan_join', {}, later, other=a)
    settle(a, later)
    settle(b, later)
    assert a['coins'] == coins and 'caravan_invite' not in a and 'caravan_invite' not in b


def test_joint_routes_are_not_reachable_and_dyes_need_the_seal(monkeypatch):
    f = farm()
    f['objects'].append(dict(id='o_dye', type='dyeworks', x=0, y=0, revision=0, level=1, jobs=[]))
    for rid in ('flood_meadows', 'steppe_kurgan', 'south_caravan'):     # provisions aside: only the route rules are tested
        monkeypatch.setitem(ROUTES, rid, dict(ROUTES[rid], inputs={}))
    have = reachable(f)
    assert 'woad' in have and 'madder_root' in have and 'saffron_stigma' not in have
    assert 'dye_indigo' not in have and 'indigo_yarn' not in have
    f['dyeworks'] = dict(unlocked={'mordant': T0, 'indigo': T0})
    assert 'dye_indigo' in reachable(f) and 'dye_indigo' not in orderable(f)


def test_trek_sites_ask_for_a_choice_and_apply_it():
    from qw_farm import trip_games as tg
    # a 3x1 strip: start at 0, a site at 1, an item at 2
    base = dict(w=3, h=1, start=0, budget=6, items={'2': 'woad'}, traps=[], gold=1, springs=[], spring_gain=3)
    plan = lambda kind: dict(base, sites={'1': kind})
    assert tg.forage_score(plan('kurgan'), 'RR') is None                      # a move before the choice
    assert tg.forage_score(plan('kurgan'), 'R1R') == 1000                     # dig: +2 finds, -3 steps
    assert tg.forage_score(plan('ford'), 'R1R') == 1000                       # wading with nothing in hand loses nothing
    assert tg.forage_score(plan('camp'), 'R1') is None                        # no find to trade for food
    assert tg.forage_score(plan('camp'), 'R2R') == 1000                       # asking the way is free
    assert tg.forage_score(plan('camp'), 'R2R2') is None                      # one choice per site
    trade = dict(base, items={'1': 'woad'}, sites={'1': 'camp'})              # the find lies on the camp itself
    assert tg.forage_score(trade, 'R1') == 0                                  # traded away
    walls = dict(base, budget=1, sites={'1': 'kurgan'})
    assert tg.forage_score(walls, 'R2') == 0 and tg.forage_score(walls, 'R2R') is None


# ---- own beds of woad and madder after BED_EXPEDITIONS expeditions (owner's decision 2026-12-10) -----------------------------------
def bed(f, i=0):
    f['objects'].append(dict(id=f'dye-bed-{i}', type='plot', x=7 + i, y=6, w=1, h=1, revision=0, crop=None))
    return f'dye-bed-{i}'


def test_dye_beds_open_after_ten_expeditions_not_by_level():
    assert C.BED_EXPEDITIONS == 10
    for cid, item in (('woad', 'woad'), ('madder_root', 'madder_root')):
        c = C.CROPS[cid]
        assert c['expeditions'] == 10 and c['level'] == 30 and not c['field'] and c['price'] == ITEMS[item]['price']
        assert ITEMS[item]['kind'] == 'expedition'   # still filed under «Дальние края» on the warehouse
        assert not C.crop_open(c, 50, 9) and C.crop_open(c, 30, 10) and not C.crop_open(c, 29, 10)
    assert 'saffron_stigma' not in C.CROPS        # saffron stays a caravan good
    f = farm(lv=45)
    b = bed(f)
    f['expeditions'] = dict(ex.blank(), trips={'flood_meadows': 6, 'steppe_kurgan': 3})
    with pytest.raises(FarmError) as e:
        cmd(f, 'plant', {'object': b, 'crop': 'woad', 'revision': 0})
    assert e.value.code == 'locked' and '10 экспедиций' in e.value.message and 'пока 9' in e.value.message
    err('locked', cmd, f, 'plant_many', {'crop': 'madder_root', 'area': None})
    assert 'woad' not in reachable(f)
    f['expeditions']['trips']['flood_meadows'] = 7
    f['inventory']['woad_seed'] = 1
    cmd(f, 'plant', {'object': b, 'crop': 'woad', 'revision': 0})
    plot = next(o for o in f['objects'] if o['id'] == b)
    assert plot['crop']['id'] == 'woad'
    before = f['inventory'].get('woad', 0)
    cmd(f, 'harvest', {'object': b, 'revision': plot['revision']}, at=plot['crop']['ready_at'] + 1)
    assert f['inventory']['woad'] == before + C.CROPS['woad']['yield_qty']
    validate_state(f)


# ---- seeds from the expeditions (owner's decision 2026-12-17): a bed planting spends one, only the far expedition brings them ------
def open_dye_farm(seeds=0):
    f = farm(lv=45)
    f['expeditions'] = dict(ex.blank(), trips={'flood_meadows': 10})
    if seeds:
        f['inventory']['woad_seed'] = seeds
    return f


def test_the_expeditions_bring_the_seeds_and_the_land_works_do_not():
    for cid, route in C.BED_SEED_ROUTE.items():
        seed = C.CROPS[cid]['seed']
        assert ITEMS[seed]['kind'] == 'bed_seed' and ITEMS[seed]['bound'] and ITEMS[seed]['price'] == 0
        assert ROUTES[route]['outputs'][seed] == C.BED_SEEDS_PER_TRIP
        assert not any(seed in r['outputs'] for r in ROUTES.values() if r['id'] != route)
    f = farm()
    collect_expedition(f)
    assert f['inventory']['woad_seed'] == C.BED_SEEDS_PER_TRIP
    validate_state(f)


def test_a_bed_planting_spends_one_seed_and_coins_and_none_without_seeds():
    f = open_dye_farm()
    b = bed(f)
    with pytest.raises(FarmError) as e:
        cmd(f, 'plant', {'object': b, 'crop': 'woad', 'revision': 0})
    assert e.value.code == 'missing_seeds' and 'Заливные луга' in e.value.message
    f['inventory']['woad_seed'] = 2
    coins = f['coins']
    cmd(f, 'plant', {'object': b, 'crop': 'woad', 'revision': 0})
    plot = next(o for o in f['objects'] if o['id'] == b)
    assert f['inventory']['woad_seed'] == 1 and f['coins'] == coins - C.CROPS['woad']['cost'] and plot['crop']['seed'] == 'woad_seed'
    validate_state(f)


def test_digging_up_in_the_undo_window_returns_the_seed_and_the_coins():
    f = open_dye_farm(seeds=1)
    b = bed(f)
    coins = f['coins']
    cmd(f, 'plant', {'object': b, 'crop': 'woad', 'revision': 0})
    plot = next(o for o in f['objects'] if o['id'] == b)
    cmd(f, 'dig_up', {'object': b, 'revision': plot['revision']})
    assert f['inventory']['woad_seed'] == 1 and f['coins'] == coins and plot['crop'] is None


def test_plant_many_and_the_tractor_stop_at_the_seeds():
    f = open_dye_farm(seeds=2)
    for i in range(4):
        bed(f, i)
    out = cmd(f, 'plant_many', {'crop': 'woad', 'area': None})
    planted = [o for o in f['objects'] if (o.get('crop') or {}).get('id') == 'woad']
    assert len(planted) == 2 and f['inventory']['woad_seed'] == 0
    err('missing_seeds', cmd, f, 'plant_many', {'crop': 'woad', 'area': None})
    g = open_dye_farm(seeds=1)
    g['equipment']['tractor'] = dict(acquired_at=0, last_run_at=None, total_runs=0)
    plots = [dict(id=bed(g, i), revision=0) for i in range(2)]
    err('missing_seeds', cmd, g, 'machine_run', {'machine': 'tractor', 'crop': 'woad', 'replant': False, 'plots': plots})


def test_dye_beds_stay_out_of_level_references_and_contracts():
    from qw_farm import market
    f = farm(lv=45)
    f['expeditions'] = dict(ex.blank(), trips={'flood_meadows': 10})
    assert 'woad' in reachable(f) and 'madder_root' in reachable(f)
    assert 'woad' not in reachable(farm(lv=45))
    for day in range(20):
        g = deepcopy(f)
        market.make_contracts(g, day)
        assert not {'woad', 'madder_root'} & {c['item'] for c in g['market']['contracts']['items']}
