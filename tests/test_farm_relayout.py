"""«Перепланировка»: the relayout command saves a whole new layout at once (qw_farm/relayout.py)."""
from copy import deepcopy
from uuid import uuid4

import pytest

from qw_farm.domain import FarmError, apply, new_farm, validate_state
from qw_farm.expansion import upgrade_state


NOW = 1000


def farm():
    """A farm with only the house and the barn left, so the test objects have room."""
    state = upgrade_state(new_farm(str(uuid4()), 'Relayout', NOW))
    state.update(coins=5000, xp=5000)
    state['objects'] = [o for o in state['objects'] if o['type'] in {'house', 'barn'}]
    return state


def put(state, kind, oid, x, y, w=1, h=1, **extra):
    obj = dict(id=oid, type=kind, x=x, y=y, w=w, h=h, revision=0, level=1, jobs=[], animal=None, animal_job=None)
    obj.update(extra)
    state['objects'].append(obj)
    return obj


def relayout(state, *moves):
    return apply(state, state, 'relayout', {'moves': [dict(object=o, x=x, y=y, orientation=r) for o, x, y, r in moves]},
                 NOW + 1, str(uuid4()))


def by_id(state, oid):
    return next(o for o in state['objects'] if o['id'] == oid)


def test_two_buildings_swap_places_and_keep_their_work():
    state = farm()
    job = dict(id='j', recipe='bread', ready_at=NOW + 600, outputs={'bread': 1}, xp=1)
    a = put(state, 'bakery', 'a', 3, 3, 2, 2, jobs=[job])
    b = put(state, 'cowshed', 'b', 5, 3, 2, 2, animal='cow', animal_job=dict(ready_at=NOW + 900, outputs={'milk': 1}))
    crop = dict(id='wheat', planted_at=NOW, ready_at=NOW + 120)
    plot = put(state, 'plot', 'p', 3, 6, crop=crop)
    before = deepcopy(state)
    text = relayout(state, ('a', 5, 3, 0), ('b', 3, 3, 0), ('p', 4, 6, 0))
    assert 'переставлено 3' in text
    assert (a['x'], a['y'], b['x'], b['y'], plot['x']) == (5, 3, 3, 3, 4)
    assert a['jobs'] == [job] and b['animal'] == 'cow' and b['animal_job'] == by_id(before, 'b')['animal_job']
    assert plot['crop'] == crop
    assert [a['revision'], b['revision'], plot['revision']] == [1, 1, 1]
    assert state['coins'] == before['coins'] and state['inventory'] == before['inventory']
    validate_state(state)


def test_overlap_or_land_edge_rejects_the_whole_layout():
    state = farm()
    a = put(state, 'bakery', 'a', 3, 3, 2, 2)
    put(state, 'cowshed', 'b', 5, 3, 2, 2)
    before = deepcopy(state)
    with pytest.raises(FarmError, match='на одной клетке') as error:
        relayout(state, ('a', 4, 3, 0))
    assert error.value.code == 'occupied'
    with pytest.raises(FarmError) as error:
        relayout(state, ('a', state['size'] - 1, 3, 0))
    assert error.value.code == 'outside_land'
    assert state == before and a['x'] == 3


def test_rotation_turns_only_rotatable_objects_and_needs_room():
    state = farm()
    shed = put(state, 'cowshed', 'b', 4, 4, 3, 2)
    relayout(state, ('b', 4, 4, 1))
    assert (shed['w'], shed['h'], shed['orientation']) == (2, 3, 1)
    put(state, 'flowerbed', 'f', 6, 6)
    with pytest.raises(FarmError) as error:
        relayout(state, ('f', 6, 6, 1))
    assert error.value.code == 'cannot_rotate'


def test_a_vanished_object_or_no_change_is_refused():
    state = farm()
    put(state, 'flowerbed', 'f', 6, 6)
    with pytest.raises(FarmError) as error:
        relayout(state, ('gone', 6, 7, 0))
    assert error.value.code == 'layout_changed'
    with pytest.raises(FarmError) as error:
        relayout(state, ('f', 6, 6, 0))
    assert error.value.code == 'layout_unchanged'
    for bad in ([], [dict(object='f', x=6, y=7)], [dict(object='f', x=6, y=7, orientation=0)] * 2,
                [dict(object='f', x=-1, y=7, orientation=0)], [dict(object='f', x=6, y=7, orientation=True)]):
        with pytest.raises(FarmError):
            apply(state, state, 'relayout', {'moves': bad}, NOW + 1, str(uuid4()))


def test_only_the_owner_relayouts():
    state, other = farm(), farm()
    put(other, 'flowerbed', 'f', 6, 6)
    with pytest.raises(FarmError) as error:
        apply(state, other, 'relayout', {'moves': [dict(object='f', x=6, y=7, orientation=0)]}, NOW + 1, str(uuid4()))
    assert error.value.status == 403
