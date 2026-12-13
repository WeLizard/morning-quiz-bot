"""«Лавка Филиныча» (docs/tasks/FARM_GOLDEN_FEATHERS.md, stage 2): looks bought for golden feathers once per account,
paid by a spend row in the journal; Филиныч's outfits are worn per slot, the decor is placed for free once bought."""
import pytest

from qw_farm import feather_shop
from qw_farm.catalog import BUILDINGS, FEATHER_SHOP
from qw_farm.domain import FarmError, apply, project, validate_state
from tests.test_farm_feathers import NOW, farm, run, seed, service


def test_the_shop_lists_eight_items_and_its_decor_is_free_catalog_decor():
    assert len(FEATHER_SHOP) == 8
    for item in feather_shop.DECOR:
        b = BUILDINGS[item]
        assert b['decor'] and b['shop'] and b['cost'] == 0 and b['level'] == 1
        assert b['source'] == f'«Лавка Филиныча»: {FEATHER_SHOP[item]["price"]} золотых перьев'
    assert all(i not in BUILDINGS for i, v in FEATHER_SHOP.items() if v['kind'] == 'outfit')
    assert {v['slot'] for v in FEATHER_SHOP.values() if v['kind'] == 'outfit'} == {'neck', 'eyes', 'head'}


def test_a_purchase_spends_feathers_once_and_dresses_filinych():
    async def scenario(db):
        account = await seed(db, farm(level=1, days=30))   # four chests and the plaque: 22 feathers
        out = {}
        async with db.transaction() as unit:
            out['buy'] = await service(unit, account).command('shop-buy-scarf-1', 'shop_buy', {'item': 'outfit_scarf'})
        for key, data in (('shop-buy-scarf-2', {'item': 'outfit_scarf'}), ('shop-buy-glass-1', {'item': 'outfit_glasses'}),
                          ('shop-buy-nothing', {'item': 'coins'})):
            async with db.transaction() as unit:
                with pytest.raises(FarmError) as caught:
                    await service(unit, account).command(key, 'shop_buy', data)
                out[key] = caught.value.code
        async with db.transaction() as unit:
            out['replay'] = await service(unit, account).command('shop-buy-scarf-1', 'shop_buy', {'item': 'outfit_scarf'})
        async with db.transaction() as unit:
            out['off'] = await service(unit, account).command('shop-wear-scarf-0', 'shop_wear', {'item': 'outfit_scarf', 'on': False})
        async with db.transaction() as unit:
            out['farm'] = (await service(unit, account).open())['farm']
        return out
    out = run(scenario)
    assert out['buy']['notice'] == ('Теперь у тебя «Вязаный шарф»: −15 золотых перьев, осталось 7. Филиныч уже в обновке.')
    assert out['buy']['golden_feathers']['balance'] == 7
    assert out['buy']['golden_feathers']['journal'][0] == dict(key='shop:outfit_scarf', title='Лавка Филиныча: Вязаный шарф',
                                                               amount=-15, at=NOW)
    assert out['replay'] == out['buy']                                   # the same command key never pays twice
    assert out['shop-buy-scarf-2'] == 'shop_owned' and out['shop-buy-glass-1'] == 'shop_feathers'
    assert out['shop-buy-nothing'] == 'shop_item'
    assert out['off']['notice'] == 'Филиныч снял: «Вязаный шарф».'
    shop = out['farm']['feather_shop']
    assert shop['wear'] == [] and next(i for i in shop['items'] if i['id'] == 'outfit_scarf') == dict(
        id='outfit_scarf', name='Вязаный шарф', price=15, kind='outfit', owned=True, look='scarf', slot='neck', worn=False)
    assert out['farm']['golden_feathers']['balance'] == 7


def test_one_outfit_per_slot_and_only_what_is_bought():
    s = farm()
    s['feather_shop'] = {'owned': ['outfit_glasses', 'outfit_scarf', 'outfit_star_hat', 'outfit_top_hat'], 'wear': []}
    for item in ('outfit_top_hat', 'outfit_scarf', 'outfit_star_hat', 'outfit_glasses'):
        s['feather_shop']['wear'] = [i for i in s['feather_shop']['wear'] if FEATHER_SHOP[i]['slot'] != FEATHER_SHOP[item]['slot']] + [item]
    validate_state(s)
    assert feather_shop.wearing(s) == ['scarf', 'glasses', 'star_hat']      # the star hat took the top hat's place
    s['feather_shop']['wear'].append('outfit_top_hat')
    with pytest.raises(FarmError):
        validate_state(s)                                                   # two hats at once
    s['feather_shop'] = {'owned': [], 'wear': ['outfit_scarf']}
    with pytest.raises(FarmError):
        validate_state(s)                                                   # worn but never bought


def free_spot(s, w, h):
    taken = {(o['x'] + dx, o['y'] + dy) for o in s['objects'] for dx in range(o.get('w', 1)) for dy in range(o.get('h', 1))}
    return next((x, y) for y in range(s['size'] - h) for x in range(s['size'] - w)
                if not any((x + dx, y + dy) in taken for dx in range(w) for dy in range(h)))


def test_decor_is_placed_for_free_only_once_bought_and_once_per_farm():
    s = farm()
    build = lambda x, y: apply(s, s, 'build', dict(type='golden_fountain', x=x, y=y), NOW, f'gf-{x}-{y}-{len(s["events"])}')
    spot = free_spot(s, 2, 2)
    with pytest.raises(FarmError) as caught:
        build(*spot)
    assert caught.value.code == 'shop_locked'
    s['feather_shop'] = {'owned': ['golden_fountain'], 'wear': []}
    coins = s['coins']
    build(*spot)
    assert s['coins'] == coins and [o['type'] for o in s['objects']].count('golden_fountain') == 1
    with pytest.raises(FarmError) as caught:
        build(*free_spot(s, 2, 2))
    assert caught.value.code == 'shop_placed'
    validate_state(s)
    assert next(i for i in project(s, s, NOW)['feather_shop']['items'] if i['id'] == 'golden_fountain')['owned']


def test_the_farm_copy_follows_the_journal():
    """A purchase moved to this account by a merge shows up on the farm before the next command."""
    async def scenario(db):
        state = farm(level=1, days=100)
        x, y = free_spot(state, 1, 1)
        account = await seed(db, state)
        async with db.transaction() as unit:
            await unit.feather_add(account, [('shop:dog_statue', 'shop', -40)], NOW)
        async with db.transaction() as unit:
            opened = (await service(unit, account).open())['farm']
        async with db.transaction() as unit:
            built = await service(unit, account).command('build-dog-statue-1', 'build', dict(type='dog_statue', x=x, y=y))
        return opened, built
    opened, built = run(scenario)
    assert next(i for i in opened['feather_shop']['items'] if i['id'] == 'dog_statue')['owned']
    assert built['notice']
