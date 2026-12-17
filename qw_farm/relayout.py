"""«Перепланировка» (owner 2026-12-17): one command saves a whole new layout of the farm.

The player rearranges objects in a client-side draft (they may overlap there and wait in a «pocket»); only the final layout
reaches the server. Positions are the only thing that changes: crops, workshop queues, animals and timers stay with their
objects, exactly as with a single ``move``. Revisions are not checked on purpose: the draft may take minutes while crops
are harvested and workshops finish, and none of that conflicts with a new place. The final layout is checked as a whole,
so two objects can swap places, which a chain of single moves cannot do on a full farm.
"""
from .domain import FarmError, land_bound, need, number, object_cells, rotatable

MOVE_KEYS = {'object', 'x', 'y', 'orientation'}


def apply(farm, data):
    moves = data['moves']
    need(isinstance(moves, list) and 0 < len(moves) <= len(farm['objects'])
         and all(isinstance(m, dict) and set(m) == MOVE_KEYS for m in moves),
         'invalid_command', 'Некорректная раскладка.', 422)
    ids = [m['object'] for m in moves]
    need(all(isinstance(i, str) for i in ids) and len(set(ids)) == len(ids), 'invalid_command', 'Некорректная раскладка.', 422)
    plan = {}
    for m in moves:
        obj = next((o for o in farm['objects'] if o['id'] == m['object']), None)
        need(obj is not None, 'layout_changed', 'На ферме пропал объект из раскладки. Открой перепланировку заново.')
        number(m['x'], 0, land_bound() - 1)
        number(m['y'], 0, land_bound() - 1)
        need(m['orientation'] in (0, 1) and type(m['orientation']) is int, 'invalid_command', 'Некорректная раскладка.', 422)
        turn = m['orientation'] != obj.get('orientation', 0)
        need(not turn or rotatable(obj['type']), 'cannot_rotate', 'Эту постройку поворачивать не нужно.')
        w, h = (obj['h'], obj['w']) if turn else (obj['w'], obj['h'])
        plan[obj['id']] = dict(x=m['x'], y=m['y'], w=w, h=h, turn=turn)
    used = {}
    for obj in farm['objects']:
        rect = {**obj, **plan.get(obj['id'], {})}
        for cell in object_cells(rect):
            if cell[0] >= farm['size'] or cell[1] >= farm['size']:
                raise FarmError('outside_land', f'«{_name(obj)}» выходит за границу участка. Сначала расширь землю.')
            other = used.get(cell)
            if other is not None:
                raise FarmError('occupied', f'«{_name(obj)}» и «{_name(other)}» стоят на одной клетке.')
            used[cell] = obj
    moved = 0
    for obj in farm['objects']:
        p = plan.get(obj['id'])
        if not p or not p['turn'] and (p['x'], p['y']) == (obj['x'], obj['y']):
            continue
        obj['x'], obj['y'], obj['w'], obj['h'] = p['x'], p['y'], p['w'], p['h']
        if p['turn']:
            obj['orientation'] = 1 - obj.get('orientation', 0)
        obj['revision'] += 1
        moved += 1
    need(moved, 'layout_unchanged', 'В раскладке ничего не изменилось.')
    return f'Новая раскладка сохранена: переставлено {moved}.'


def _name(obj):
    from .catalog import BUILDINGS, TREES
    if obj['type'] == 'plot':
        return 'Грядка'
    if obj['type'] == 'tree':
        return TREES.get(obj.get('species'), {}).get('name', 'Дерево')
    return BUILDINGS.get(obj['type'], {}).get('name', obj['type'])
