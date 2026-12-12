"""Neighbours' mischief without consent (owner, 2026-12-12): theft from a ripe bed, a trifle from the barn, harmless pranks,
and the guard dog as the only protection."""
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest

from qw_farm import economy, mischief
from qw_farm.catalog import LEVELS
from qw_farm.domain import FarmError, apply, new_farm, project
from qw_farm.expansion import upgrade_state

MSK = timezone(timedelta(hours=3))
T0 = int(datetime(2026, 12, 12, 12, 0, tzinfo=MSK).timestamp())


def farm(name, inv=None):
    f = upgrade_state(new_farm(str(uuid4()), name, T0))
    f.update(xp=LEVELS[5], coins=500, starter_credit=0, inventory=dict(inv or {}))
    f['stats']['harvests'] = 4
    f['progress'].update(day=10 ** 9, dew=10 ** 9, last=10 ** 9, pool=0)
    economy.state(f)['billed_day'] = 10 ** 9
    return f


def neighbours(a, b):
    a['neighbors'][b['id']] = {'name': b['name'], 'status': 'accepted'}
    b['neighbors'][a['id']] = {'name': a['name'], 'status': 'accepted'}


def ripe_bed(f, qty=3, crop='carrot'):
    bed = next(o for o in f['objects'] if o['type'] == 'plot')
    bed['crop'] = dict(id=crop, planted_at=T0 - 100, ready_at=T0 - 1, yield_qty=qty, xp=3, helped=False, cost=0, gift=0)
    return bed


def steal(thief, owner, bed, at=T0, key='c1'):
    return apply(thief, owner, 'steal', {'object': bed['id'], 'revision': bed['revision']}, at, key)


def pair(dog=False):
    thief, owner = farm('Вор'), farm('Хозяин')
    neighbours(thief, owner)
    if dog:
        owner['helpers']['watchdog'] = dict(acquired_at=T0, shift=None, total_runs=0)
    return thief, owner


def test_steal_takes_a_couple_never_the_whole_bed_and_the_owner_sees_who():
    thief, owner = pair()
    bed = ripe_bed(owner, 3)
    text = steal(thief, owner, bed)
    assert 'Стащено' in text
    assert thief['inventory'].get('carrot') == 2 and bed['crop']['yield_qty'] == 1 and bed['crop']['stolen']
    assert 'Вор' in owner['events'][0]['text'] and 'тащит с грядки' in owner['events'][0]['text']
    with pytest.raises(FarmError) as again:
        steal(thief, owner, bed, key='c2')
    assert again.value.code in {'already_stolen', 'daily_limit'}


def test_steal_needs_neighbours_a_ripe_bed_and_more_than_one_piece():
    thief, owner = farm('Вор'), farm('Хозяин')
    bed = ripe_bed(owner, 3)
    with pytest.raises(FarmError) as stranger:
        steal(thief, owner, bed)
    assert stranger.value.code in {'not_neighbor', 'private_farm'}
    neighbours(thief, owner)
    bed['crop']['ready_at'] = T0 + 60
    with pytest.raises(FarmError) as green:
        steal(thief, owner, bed)
    assert green.value.code == 'not_ripe'
    bed['crop'].update(ready_at=T0 - 1, yield_qty=1)
    with pytest.raises(FarmError) as single:
        steal(thief, owner, bed)
    assert single.value.code == 'too_small'


def test_no_consent_needed_even_when_the_owner_switched_everything_off():
    thief, owner = pair()
    owner['settings'].update(allow_help=False, allow_gifts=False, allow_trade=False, allow_pranks=False)
    assert 'Стащено' in steal(thief, owner, ripe_bed(owner))
    assert apply(thief, owner, 'prank', {'kind': 'raccoon'}, T0, 'p1')
    assert owner['pranks'][0]['kind'] == 'raccoon'


def test_one_bed_per_neighbour_a_day_and_new_players_cannot_steal():
    thief, owner = pair()
    owner['objects'] = [o for o in owner['objects'] if o['type'] != 'plot'] + [
        dict(id=f'plot_{i}', type='plot', x=3 + i, y=6, w=1, h=1, revision=0, crop=None) for i in range(2)]
    first, second = (ripe_bed_at(owner, i) for i in range(2))
    steal(thief, owner, first)
    with pytest.raises(FarmError) as limit:
        steal(thief, owner, second, key='c2')
    assert limit.value.code == 'daily_limit'
    assert 'Стащено' in steal(thief, owner, second, at=T0 + 86400, key='c3')
    rookie, owner2 = pair()
    rookie['stats']['harvests'] = 3
    with pytest.raises(FarmError) as locked:
        steal(rookie, owner2, ripe_bed(owner2))
    assert locked.value.code == 'mischief_locked'


def ripe_bed_at(f, i):
    bed = next(o for o in f['objects'] if o['id'] == f'plot_{i}')
    bed['crop'] = dict(id='carrot', planted_at=T0 - 100, ready_at=T0 - 1, yield_qty=3, xp=3, helped=False, cost=0, gift=0)
    return bed


def caught_day(thief, owner, kind):
    return next(T0 + d * 86400 for d in range(60) if mischief._roll(thief, owner, kind, T0 + d * 86400) < mischief.CATCH_PERCENT)


def free_day(thief, owner, kind):
    return next(T0 + d * 86400 for d in range(60) if mischief._roll(thief, owner, kind, T0 + d * 86400) >= mischief.CATCH_PERCENT)


def test_the_dog_catches_some_days_the_thief_pays_the_owner_and_takes_nothing():
    thief, owner = pair(dog=True)
    bed = ripe_bed(owner, 3)
    at = caught_day(thief, owner, 'steal')
    coins = thief['coins'], owner['coins']
    text = steal(thief, owner, bed, at=at)
    assert 'поймал' in text
    assert thief['coins'] == coins[0] - mischief.FINE and owner['coins'] == coins[1] + mischief.FINE
    assert bed['crop']['yield_qty'] == 3 and 'carrot' not in thief['inventory']
    assert 'Пёс Дружок поймал вора' in owner['events'][0]['text'] and 'Вор' in owner['events'][0]['text']
    other_thief, other_owner = pair(dog=True)
    bed2 = ripe_bed(other_owner, 3)
    assert 'Стащено' in steal(other_thief, other_owner, bed2, at=free_day(other_thief, other_owner, 'steal'))


def test_the_dogs_mood_is_fixed_for_the_day_so_retrying_cannot_dodge_it():
    thief, owner = pair(dog=True)
    at = caught_day(thief, owner, 'steal')
    assert all(mischief._roll(thief, owner, 'steal', at + s) == mischief._roll(thief, owner, 'steal', at) for s in (1, 600, 3600))


def test_without_a_dog_nobody_is_caught_and_a_broke_thief_pays_what_he_has():
    thief, owner = pair()
    assert not mischief.guarded(owner)
    thief2, owner2 = pair(dog=True)
    thief2['coins'] = 7
    ripe = ripe_bed(owner2)
    steal(thief2, owner2, ripe, at=caught_day(thief2, owner2, 'steal'))
    assert thief2['coins'] == 0 and owner2['coins'] == 507


def test_pinch_takes_one_piece_of_something_the_owner_has_more_than_twenty_of_with_a_note():
    thief, owner = pair()
    owner['inventory'] = {'wheat': 21, 'egg': 20}
    text = apply(thief, owner, 'pinch', {}, T0, 'k1')
    assert 'Стащено со склада' in text
    assert owner['inventory']['wheat'] == 20 and thief['inventory'].get('wheat') == 1 and owner['inventory']['egg'] == 20
    assert 'записку' in owner['events'][0]['text']
    with pytest.raises(FarmError) as limit:
        apply(thief, owner, 'pinch', {}, T0 + 1, 'k2')
    assert limit.value.code in {'daily_limit', 'nothing_to_pinch'}
    thief3, owner3 = pair()
    owner3['inventory'] = {'wheat': 20}
    with pytest.raises(FarmError) as poor:
        apply(thief3, owner3, 'pinch', {}, T0, 'k3')
    assert poor.value.code == 'nothing_to_pinch'


def test_pranks_have_three_kinds_and_one_tap_clears_any_of_them():
    for kind, gone in (('goose', 'Гусь'), ('raccoon', 'Енот'), ('goat', 'Коза')):
        thief, owner = pair()
        apply(thief, owner, 'prank', {'kind': kind}, T0, 'p')
        assert owner['pranks'][0]['kind'] == kind and owner['events'][0]['kind'] == kind
        assert gone in apply(owner, owner, 'clear_prank', {}, T0 + 5, 'clear')
        assert owner['pranks'] == []
    thief, owner = pair()
    with pytest.raises(FarmError) as bad:
        apply(thief, owner, 'prank', {'kind': 'bear'}, T0, 'p')
    assert bad.value.code == 'invalid_command'
    assert apply(thief, owner, 'prank', {}, T0, 'p2') and owner['pranks'][0]['kind'] == 'goose'


def test_the_visitor_sees_the_dog_and_may_make_mischief_only_as_a_neighbour():
    thief, owner = pair(dog=True)
    seen = project(owner, thief, T0)
    assert seen['guarded'] is True and seen['permissions']['mischief'] is True
    stranger = farm('Чужой')
    owner['settings']['visibility'] = 'public'
    assert project(owner, stranger, T0)['permissions']['mischief'] is False
    assert 'guarded' not in project(owner, owner, T0)


def test_the_guard_dog_is_hired_once_and_never_works_shifts():
    owner = farm('Хозяин')
    assert 'Пёс Дружок' in apply(owner, owner, 'hire_helper', {'helper': 'watchdog'}, T0, 'h')
    assert mischief.guarded(owner)
    with pytest.raises(FarmError) as shift:
        apply(owner, owner, 'start_shift', {'worker': 'watchdog', 'shift': 'short'}, T0, 's')
    assert shift.value.code == 'guard'
