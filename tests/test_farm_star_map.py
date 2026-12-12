"""«Карта звездочёта»: chapters of the far lands' residents, the keepsakes and the finale (FARM_DYEWORKS_AND_ENDGAME.md §4а.9,
part 4)."""
import pytest

from qw_farm import land_guides as lg, star_map as sm, farm_rewards
from qw_farm.catalog import LEVELS, BUILDINGS
from qw_farm.domain import FarmError, apply, new_farm, validate_state, project
from qw_farm.expansion import upgrade_state

T0 = 1_800_000_000
seq = iter(range(1, 100000))
n = [0]


def farm(lv=40):
    f = upgrade_state(new_farm('00000000-0000-4000-8000-0000000003%02d' % next(seq), 'Ферма', T0))
    f.update(xp=LEVELS[lv - 1], coins=10 ** 7, starter_credit=0)
    for item, q in dict(bread=900, cheese=200, tea=200, wood=900, cut_stone=90, woad=200, herbs=100, honey=400, flax=400,
                        madder_root=100, hay=100).items():
        f['inventory'][item] = q
    return f


def cmd(f, kind, data, at=T0):
    n[0] += 1
    return apply(f, f, kind, data, at, f'sm{n[0]:06d}')


def err(code, fn, *a, **k):
    with pytest.raises(FarmError) as e:
        fn(*a, **k)
    assert e.value.code == code, e.value.code


def expedition(f, land='flood_meadows', at=T0):
    cmd(f, 'start_trip', dict(route=land, guide=''), at)
    trip = f['trips'][-1]
    cmd(f, 'collect_trip', dict(trip=trip['id']), trip['ready_at'])
    return trip['ready_at']


def work(f, q, at, route='meadow_weaving'):
    """A work on the land played by the player: the game's result is set as the server would after ``trip_play``."""
    cmd(f, 'start_trip', dict(route=route, guide=''), at)
    trip = f['trips'][-1]
    trip['game'].update(state='done', q=q, score=0)
    cmd(f, 'collect_trip', dict(trip=trip['id']), trip['ready_at'])
    return trip['ready_at']


def camp(f, land='flood_meadows', at=T0):
    cmd(f, 'land_camp', dict(land=land), at)
    cmd(f, 'land_camp', dict(land=land), at)


def order(f, land, at):
    o = lg.order_of(f, land, lg.day_of(at))
    f['inventory'][o['item']] = f['inventory'].get(o['item'], 0) + o['qty']
    return cmd(f, 'land_order', dict(land=land, day=lg.day_of(at), item=o['item']), at)


def chapter(f, land='flood_meadows'):
    return sm.chapter(f, land)


def test_every_land_tells_four_chapters_and_gives_a_keepsake_the_catalog_knows():
    assert set(sm.STORY) == set(lg.GUIDES)
    for land, texts in sm.STORY.items():
        assert len(texts) == 4 and all(t.startswith('«') and t.rstrip('.').endswith('»') for t in texts)
        ks = sm.KEEPSAKES[land]
        assert BUILDINGS[ks]['keepsake'] and BUILDINGS[ks]['cost'] == 0 and (BUILDINGS[ks]['w'], BUILDINGS[ks]['h']) == (1, 1)
    assert BUILDINGS[sm.GLOBE]['keepsake']
    # never a reward of the village fund or the owner
    assert not any(BUILDINGS[k].get('keepsake') for k in farm_rewards.ALLOWED_DECOR)


def test_no_chapter_without_the_camp():
    f = farm()
    at = expedition(f)
    at = expedition(f, at=at)
    assert chapter(f) == 0 and project(f, f, at)['star_map']['lands'] == {}


def test_the_four_chapters_follow_the_triggers_in_order():
    f = farm()
    at = expedition(f)
    camp(f, at=at)
    # a good work before chapter 1 does not jump ahead
    at = work(f, 1400, at)
    assert chapter(f) == 0
    at = expedition(f, at=at)
    assert chapter(f) == 1
    view = project(f, f, at)['star_map']['lands']['flood_meadows']
    assert view == dict(ch=1, read=0, chapters=[sm.STORY['flood_meadows'][0]], keepsake='ks_basket', keepsake_name='Корзина Варвары',
                sheet='Река и луга')
    # an order before chapter 2 does not open chapter 3
    order(f, 'flood_meadows', at)
    assert chapter(f) == 1
    # an average game is not enough, ×1,3 is
    at = work(f, 1290, at)
    assert chapter(f) == 1
    at = work(f, 1300, at)
    assert chapter(f) == 2
    at += 86400
    text = order(f, 'flood_meadows', at)
    assert chapter(f) == 3 and 'новая глава' in text
    # friendship «Друг» at 10 points opens the last chapter
    while f['land_guides']['flood_meadows']['rep'] < sm.FRIEND - 1:
        at += 86400
        order(f, 'flood_meadows', at)
        assert chapter(f) == 3
    at += 86400
    order(f, 'flood_meadows', at)
    assert chapter(f) == 4
    validate_state(f)


def test_a_friend_before_chapter_three_gets_three_and_four_with_one_order():
    f = farm()
    at = expedition(f)
    camp(f, at=at)
    f['land_guides']['flood_meadows']['rep'] = sm.FRIEND
    at = expedition(f, at=at)
    at = work(f, 1600, at)
    order(f, 'flood_meadows', at)
    assert chapter(f) == 4


def test_reading_chapters_one_by_one_gives_the_sheet_and_the_keepsake():
    f = farm()
    err('no_chapter', cmd, f, 'star_read', dict(land='flood_meadows'))
    err('unknown_land', cmd, f, 'star_read', dict(land='moon'))
    f['land_guides'] = {'flood_meadows': dict(camp=2, rep=10, day=None)}
    f['star_map'] = dict(lands={'flood_meadows': dict(ch=4, read=0)}, finale=False)
    err('keepsake_locked', cmd, f, 'build', dict(type='ks_basket', x=0, y=0))
    for i in range(1, 4):
        assert 'глава' in cmd(f, 'star_read', dict(land='flood_meadows'))
        assert f['star_map']['lands']['flood_meadows']['read'] == i
    coins, xp = f['coins'], f['xp']
    assert 'Корзина Варвары' in cmd(f, 'star_read', dict(land='flood_meadows'))
    assert (f['coins'], f['xp']) == (coins, xp)                    # the story pays nothing but itself
    err('no_chapter', cmd, f, 'star_read', dict(land='flood_meadows'))
    view = project(f, f, T0)['star_map']
    assert view['sheets'] == ['flood_meadows'] and view['keepsakes'] == ['ks_basket'] and 'finale_text' not in view
    validate_state(f)


def test_a_keepsake_stands_once_and_costs_nothing():
    f = farm()
    f['land_guides'] = {'flood_meadows': dict(camp=2, rep=10, day=None)}
    f['star_map'] = dict(lands={'flood_meadows': dict(ch=4, read=4)}, finale=False)
    spot = next((x, y) for y in range(20) for x in range(20) if _free(f, x, y))
    coins = f['coins']
    cmd(f, 'build', dict(type='ks_basket', x=spot[0], y=spot[1]))
    assert f['coins'] == coins and any(o['type'] == 'ks_basket' for o in f['objects'])
    spot = next((x, y) for y in range(20) for x in range(20) if _free(f, x, y))
    err('keepsake_placed', cmd, f, 'build', dict(type='ks_basket', x=spot[0], y=spot[1]))
    err('keepsake_locked', cmd, f, 'build', dict(type='ks_globe', x=spot[0], y=spot[1]))


def _free(f, x, y):
    from qw_farm.domain import place
    import copy
    g = copy.deepcopy(f)
    try:
        place(g, x, y, 1, 1)
        return True
    except FarmError:
        return False


def test_the_finale_needs_all_eight_sheets_and_gives_the_globe():
    f = farm()
    f['star_map'] = dict(lands={land: dict(ch=4, read=4) for land in list(sm.STORY)[:7]}, finale=False)
    err('map_incomplete', cmd, f, 'star_read', dict(land='finale'))
    last = list(sm.STORY)[7]
    f['star_map']['lands'][last] = dict(ch=4, read=4)
    assert project(f, f, T0)['star_map']['finale_text'] == sm.FINALE_TEXT
    cmd(f, 'star_read', dict(land='finale'))
    view = project(f, f, T0)['star_map']
    assert view['finale'] is True and view['keepsakes'][-1] == 'ks_globe' and len(view['keepsakes']) == 9
    err('finale_read', cmd, f, 'star_read', dict(land='finale'))
    validate_state(f)


def test_a_broken_state_is_refused():
    f = farm()
    f['star_map'] = dict(lands={'flood_meadows': dict(ch=1, read=2)}, finale=False)
    err('invalid_state', validate_state, f)
    f['star_map'] = dict(lands={}, finale=True)
    err('invalid_state', validate_state, f)


def test_the_pack_counts_when_the_load_came_through_whole():
    assert sm._good_game(dict(kind='pack', state='done', master=4, cracked=0, q=1000))
    assert not sm._good_game(dict(kind='pack', state='done', master=12, cracked=0, q=1000))   # nobody played
    assert not sm._good_game(dict(kind='pack', state='done', master=0, cracked=1, q=1500))
    assert not sm._good_game(dict(kind='weave', state='open', q=1600))
