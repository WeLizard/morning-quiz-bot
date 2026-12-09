"""Красильня варит красители: печать этапа «Записки красильщика» открывает ровно свой рецепт.

Задача — docs/tasks/FARM_DYEWORKS_AND_ENDGAME.md §3.4. Единственная точка, которая говорит,
с какого уровня ферма готовит рецепт, — ``textile.recipe_level``; здесь проверяется её путь
игрока: очередь, сбор партии, помощники, контракты и привязка краски к ферме.
"""
from copy import deepcopy

import pytest

from qw_farm import construction, dyeworks, farm_rewards, market, tavern, textile
from qw_farm.catalog import (BUILDINGS, DYES, ITEMS, LEVELS, RECIPES, _av, _xp_r9, level)
from qw_farm.domain import FarmError, apply, make_order, orderable, project, reachable, validate_state
from qw_farm.expansion import WORKSHOP_TYPES, plan_repeats, restartable
from tests.test_farm_automation_r7 import T0, add_building, cmd, err, farm

SEAL_OF = {recipe: stage for stage, recipe, _, _ in dyeworks.NOTES}
DYE_OF = {'indigo': 'dye_indigo', 'madder': 'dye_madder', 'saffron': 'dye_saffron'}
LOCKED = 10 ** 6


def dyefarm(seals=(), level=32):
    """Ферма с построенной Красильней, полным сырьём и выученными печатями ``seals`` (этапы «Алхимии»)."""
    state = farm(xp=LEVELS[level - 1])
    add_building(state, 'dyeworks', 'dw', 0, 0)
    state['inventory'].update({'wood': 60, 'herbs': 60, 'woad': 60, 'madder_root': 60, 'saffron_stigma': 60, 'linen': 20})
    if seals:
        assert dyeworks.learn(state, set(seals), T0)
    return state


def provisioned(state):
    """Buildings that make the provisions of an expedition (bread, cheese, tea): the raw dye plants become reachable."""
    for i, b in enumerate(('mill', 'bakery', 'dairy', 'teahouse', 'cowshed', 'feedmill')):
        if not any(o['type'] == b for o in state['objects']):
            add_building(state, b, 'p_' + b, 3 * i, 6)
    for o in state['objects']:
        if o['type'] == 'cowshed':
            o['animal'] = 'cow'
    return state


# ---- каталог --------------------------------------------------------------------------------------------------------------------------------

def test_dyeworks_is_an_ordinary_workshop_of_level_25():
    spec = BUILDINGS['dyeworks']
    assert (spec['name'], spec['level'], spec['decor'], spec['w'], spec['h']) == ('Красильня', 25, False, 2, 2)
    assert 6000 <= spec['cost'] <= 9000, 'цена Красильни должна стоять рядом с соседними мастерскими L20-26'
    assert 'dyeworks' in WORKSHOP_TYPES


def test_every_note_teaches_its_own_recipe_in_the_dyeworks():
    assert len(dyeworks.NOTES) == 4 and len(set(SEAL_OF.values())) == 4
    for stage, recipe_id, name, _ in dyeworks.NOTES:
        recipe = RECIPES[recipe_id]
        assert recipe['building'] == 'dyeworks'
        assert recipe['level'] == BUILDINGS['dyeworks']['level'], 'уровень Красильни: дальше открывает только печать'
        assert recipe['dyeworks'] == recipe_id, 'гейт называет ту самую записку, что учит рецепту'
        assert recipe['xp'] == _xp_r9('dyeworks', recipe['seconds'])
        assert not recipe.get('exclusive') and not recipe.get('scroll'), 'Красильня — не лавка и не свиток'
    assert RECIPES['mordant']['outputs'] == {'mordant': RECIPES['mordant']['outputs']['mordant']}
    for recipe_id, dye in DYE_OF.items():
        assert list(RECIPES[recipe_id]['outputs']) == [dye], f'{recipe_id}: записка учит краске {dye}'


def test_mordant_is_a_bound_reagent_like_compost():
    spec = ITEMS['mordant']
    assert spec['kind'] == 'product' and spec['bound'] and spec['level'] == 25
    assert spec['price'] < ITEMS['dye_indigo']['price'], 'протрава — вспомогательный ресурс, а не товар'


def test_dye_baskets_pay_like_a_workshop_and_cheaper_than_the_magpie():
    for recipe_id, dye in DYE_OF.items():
        recipe = RECIPES[recipe_id]
        value_in = sum(ITEMS[k]['price'] * q for k, q in recipe['inputs'].items())
        value_out = sum(ITEMS[k]['price'] * q for k, q in recipe['outputs'].items())
        labor = value_out - value_in
        assert labor > 0, recipe_id
        assert abs(labor - _av(recipe['seconds'], recipe['level'])) <= 0.10 * _av(recipe['seconds'], recipe['level']), \
            f'{recipe_id}: работа должна стоить по закону мастерских, а не на глаз'
        assert value_out >= value_in, f'{recipe_id}: каталог требует выход не дешевле входа'
        assert value_in / recipe['outputs'][dye] < ITEMS[dye]['price'], \
            f'{recipe_id}: сырьё должно обходиться дешевле, чем краситель у Сороки (§3.4)'
    # протрава варится из того, что ферма уже приносит из «За околицей»
    assert set(RECIPES['mordant']['inputs']) <= {'wood', 'herbs'}


# ---- гейт по печати --------------------------------------------------------------------------------------------------------------------------------

def test_recipes_are_locked_until_their_seal_is_recorded():
    state = dyefarm()
    for recipe_id in (r for _, r, _, _ in dyeworks.NOTES):
        assert textile.recipe_level(state, RECIPES[recipe_id]) == LOCKED


def test_a_seal_opens_only_its_own_recipe():
    state = dyefarm([SEAL_OF['indigo']])
    assert textile.recipe_level(state, RECIPES['indigo']) == 25
    assert textile.recipe_level(state, RECIPES['madder']) == LOCKED
    assert textile.recipe_level(state, RECIPES['saffron']) == LOCKED
    assert textile.recipe_level(state, RECIPES['mordant']) == LOCKED


def test_nothing_is_reachable_and_no_batch_starts_without_seals():
    state = dyefarm()
    assert not ({'mordant', *DYES} & set(reachable(state)))
    for recipe_id in ('mordant', 'indigo', 'madder', 'saffron'):
        assert err(state, 'queue', {'object': 'dw', 'recipe': recipe_id}) == 'wrong_building'
    assert state['objects'][0]['jobs'] == []


def test_mordant_comes_first_and_feeds_the_dyes():
    state = dyefarm([SEAL_OF['mordant']])
    assert err(state, 'queue', {'object': 'dw', 'recipe': 'indigo'}) == 'wrong_building'
    cmd(state, 'queue', {'object': 'dw', 'recipe': 'mordant'})
    assert 'mordant' not in state['inventory'] and state['inventory']['wood'] == 60 - RECIPES['mordant']['inputs']['wood']
    job = state['objects'][0]['jobs'][0]
    job['ready_at'] = T0
    cmd(state, 'collect', {'object': 'dw', 'job': job['id']}, T0)
    assert state['inventory']['mordant'] == RECIPES['mordant']['outputs']['mordant']
    assert 'mordant' in reachable(state) and textile.recipe_level(state, RECIPES['mordant']) == 25


def test_a_sealed_dye_batches_through_the_whole_cycle():
    state = dyefarm([SEAL_OF['mordant'], SEAL_OF['indigo']])
    for _ in range(RECIPES['indigo']['inputs']['mordant']):
        cmd(state, 'queue', {'object': 'dw', 'recipe': 'mordant'})
    for job in state['objects'][0]['jobs']:
        job['ready_at'] = T0
    for job in list(state['objects'][0]['jobs']):
        cmd(state, 'collect', {'object': 'dw', 'job': job['id']}, T0)
    before = dict(state['inventory'])
    xp_before, crafts_before = state['xp'], state['stats']['crafts']
    assert 'mordant' in before and before['woad'] >= RECIPES['indigo']['inputs']['woad']
    cmd(state, 'queue', {'object': 'dw', 'recipe': 'indigo'})
    job = state['objects'][0]['jobs'][0]
    assert job['seconds'] == RECIPES['indigo']['seconds'] and job['xp'] == RECIPES['indigo']['xp']
    job['ready_at'] = T0
    cmd(state, 'collect', {'object': 'dw', 'job': job['id']}, T0)
    assert state['inventory']['dye_indigo'] == RECIPES['indigo']['outputs']['dye_indigo']
    assert state['inventory']['woad'] == before['woad'] - RECIPES['indigo']['inputs']['woad']
    assert state['stats']['crafts'] == crafts_before + 1
    validate_state(state)


def test_the_dyeworks_feeds_the_tailor_recipes_of_the_same_colour():
    plain, state = dyefarm(), dyefarm([SEAL_OF['mordant'], SEAL_OF['indigo']])
    for grown in (plain, state):
        add_building(grown, 'tailor', 'tl', 4, 0)
        add_building(grown, 'loom', 'lm', 6, 0)           # the tailor starts from linen, and linen is woven
        provisioned(grown)                                 # woad comes from an expedition: bread, cheese and tea go along
    assert not {'dye_indigo', 'indigo_linen'} & set(reachable(plain))   # a built dyeworks without a seal opens nothing
    state['inventory'].update({'mordant': 2, 'woad': 6, 'linen': 4})
    cmd(state, 'queue', {'object': 'dw', 'recipe': 'indigo'})
    job = state['objects'][0]['jobs'][0]
    job['ready_at'] = T0
    cmd(state, 'collect', {'object': 'dw', 'job': job['id']}, T0)
    assert {'dye_indigo', 'indigo_linen'} <= set(reachable(state))


# ---- помощники и контракты --------------------------------------------------------------------------------------------------------------------------------

def test_bulk_repeat_and_the_workshop_rotation_skip_unlearned_recipes():
    state = dyefarm([SEAL_OF['mordant'], SEAL_OF['saffron']])
    state['objects'][0].update(recipes_memory=['mordant', 'indigo', 'madder', 'saffron'], recipe_cursor=0)
    state['inventory']['mordant'] = 12
    started = [start['recipe'] for start in plan_repeats(state, None, 'fill_queues')['starts']]
    assert 'saffron' in started and not set(started) & {'indigo', 'madder'}, started
    cmd(state, 'fill_queues', {'area': None})
    assert not [job for job in state['objects'][0]['jobs'] if job['recipe'] in {'indigo', 'madder'}]
    solo = dyefarm([SEAL_OF['mordant']])
    solo['inventory']['mordant'] = 5
    solo['objects'][0].update(recipes_memory=['indigo', 'madder'], recipe_cursor=0)
    assert plan_repeats(solo, None, 'fill_queues')['starts'] == []
    assert 'locked_recipe' in plan_repeats(solo, None, 'fill_queues')['reasons']
    assert restartable(solo, solo['objects'][0], level(solo['xp'])) is None
    dyeworks.learn(solo, {SEAL_OF['madder']}, T0)
    assert restartable(solo, solo['objects'][0], level(solo['xp']))['id'] == 'madder'


def test_contracts_never_ask_for_a_dye_that_was_not_learned():
    for day in range(5):
        state = dyefarm()
        market.make_contracts(state, day)
        assert not [c for c in state['market']['contracts']['items'] if c['item'] in DYES]
    state = dyefarm(list(SEAL_OF.values()))
    for day in range(30):
        market.make_contracts(state, day)
    assert any(c['item'] in DYES for c in state['market']['contracts']['items']), \
        'выученные краски должны становиться целью заказов, как обещает §3.4'


# ---- привязка к ферме --------------------------------------------------------------------------------------------------------------------------------

@pytest.mark.parametrize('item', ['mordant', *DYES])
def test_dyer_goods_never_leave_the_farm(item):
    state, peer = dyefarm(list(SEAL_OF.values())), farm(fid='00000000-0000-0000-0000-00000000f102')
    state['inventory'][item] = 5
    state['stats']['orders'] = 3                                  # the neighbour shop is open, so 'bound_item' is the reason that matters
    for left, right in ((state, peer), (peer, state)):
        left['neighbors'][right['id']] = dict(name=right['name'], status='accepted', accepted_at=T0 - 86401)
    assert ITEMS[item]['bound'] is True and item not in farm_rewards.ALLOWED_ITEMS
    assert err(state, 'sell', {'item': item, 'qty': 1}) == 'bound_item'
    assert err(state, 'list', {'item': item, 'qty': 1, 'unit_price': ITEMS[item]['price']}) == 'bound_item'
    before = deepcopy(state)
    with pytest.raises(FarmError) as error:
        apply(state, peer, 'gift', {'item': item, 'qty': 1}, T0, 'gift-dyer-good')
    assert error.value.code == 'bound_item' and state == before


def test_the_tavern_never_serves_a_bound_dyer_good():
    state = dyefarm(list(SEAL_OF.values()))
    add_building(state, 'kitchen', 'kt', 4, 0)
    for dye in DYES:
        state['inventory'][dye] = 5
    assert not [dish for dish in tavern.dishes(state) if ITEMS[dish].get('bound')]


def test_residents_and_the_caravan_never_ask_for_a_bound_dyer_good():
    # Learned dyer goods are reachable (contracts may ask to CRAFT them), but they never leave the farm: an order would
    # pay coins for them, and a caravan crate of them could never be loaded (caravan_fill refuses bound goods).
    state = provisioned(dyefarm(list(SEAL_OF.values())))
    # saffron stigmas come only from the neighbours' caravan, so the saffron dye is never counted as reachable
    assert {'mordant', 'dye_indigo', 'dye_madder'} <= set(reachable(state)) and 'dye_saffron' not in reachable(state)
    assert not [i for i in orderable(state) if ITEMS[i].get('bound')]
    asked = set()
    for seq in range(400):
        state['order_seq'] = seq
        asked.update(make_order(state, 0, T0)['needs'])
        market.make_caravan(state, T0)
        asked.update(c['item'] for c in state['market']['caravan']['crates'])
    assert not [i for i in asked if ITEMS[i].get('bound')]


def test_a_merge_keeps_learned_recipes_craftable():
    main, secondary = dyefarm([SEAL_OF['mordant']]), dyefarm([SEAL_OF['madder']])
    construction.merge_effect_state(main, secondary, T0)
    assert sorted(dyeworks.unlocked(main)) == ['madder', 'mordant']
    assert textile.recipe_level(main, RECIPES['madder']) == 25


def test_the_client_view_hides_what_is_not_learned():
    state = dyefarm([SEAL_OF['indigo']])
    view = project(state, state, T0)
    assert [r['recipe'] for r in view['dyeworks']['recipes']] == ['indigo']
    assert 'madder' not in {r['recipe'] for r in view['dyeworks']['recipes']}
