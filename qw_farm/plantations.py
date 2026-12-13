"""Perennial plantations. Each purchased hectare has its own cycle and revision."""
from datetime import datetime, timedelta, timezone

from . import festivals, market, plantation_game, progression, winter_dome
from .catalog import ITEMS, PLANTATION_UPKEEP, PLANTATION_WINTER_UPKEEP, level
from .domain import duration, find, inventory, named, need, number, pay
from .economy import DAY, TZ_OFFSET


STEPS = {
    1: dict(level=32, ha=1, cost=150_000),
    2: dict(level=36, ha=1, cost=280_000),
    3: dict(level=41, ha=2, cost=520_000),
    4: dict(level=46, ha=2, cost=900_000),
}
STEP_ENDS = tuple(sum(STEPS[n]['ha'] for n in STEPS if n <= step) for step in STEPS)
MAX_HECTARES = STEP_ENDS[-1]
CULTURES = {
    'vineyard': dict(name='Виноград', level=32, cost=40_000, juvenile=3, seconds=2 * DAY,
                     yield_qty=98, item='grape', xp=80, winter_pause=True),
    'tea_garden': dict(name='Чайный куст', level=32, cost=30_000, juvenile=2, seconds=DAY,
                       yield_qty=95, item='tea_leaf', xp=40, winter_pause=False),
    'coffee_grove': dict(name='Кофейное дерево', level=38, cost=60_000, juvenile=4, seconds=3 * DAY,
                         yield_qty=135, item='coffee_cherry', xp=120, winter_pause=False),
    'cotton_field': dict(name='Хлопчатник', level=41, cost=25_000, juvenile=1, seconds=2 * DAY,
                         yield_qty=155, item='cotton', xp=80, winter_pause=True),
}
YOUNG_HARVESTS = 3
YOUNG_PCT = 60
AUTO_QUALITY = 90
XP_MULTIPLIER = 8
PRUNE_HARVESTS = 4
PRUNE_BONUS = 15
# Humate on a hectare (FARM_FERTILIZERS.md, FARM_PLANTATIONS.md 4.3): 6 units a hectare add 10% to the quantity of the current
# cycle's harvest. The percent is frozen in the cycle when spent; a cycle takes humate once; an unripe cycle that is uprooted loses it.
HUMATE_ITEM = 'humate'
HUMATE_PER_HECTARE = 6
HUMATE_BONUS = 10
MOSCOW = timezone(timedelta(seconds=TZ_OFFSET))

SCHEMAS = {
    'buy_plantation': {'step'},
    'plant_plantation': {'plantation', 'revision', 'crop'},
    'uproot_plantation': {'plantation', 'revision'},
    'plantation_auto': {'plantation', 'revision'},
    'plantation_start': {'plantation', 'revision', 'op'},
    'plantation_finish': {'plantation', 'run', 'path'},
    'build_dome': {'plantation', 'revision'},
    'fertilize_plantation': {'plantation', 'revision'},
}


def winter_window(at):
    """The current or next Moscow winter as a half-open interval."""
    local = datetime.fromtimestamp(at, MOSCOW)
    year = local.year - (local.month < 3)
    return (int(datetime(year, 12, 1, tzinfo=MOSCOW).timestamp()),
            int(datetime(year + 1, 3, 1, tzinfo=MOSCOW).timestamp()))


def upkeep_per_hectare(crop, at=None, dome=False):
    """A culture that sleeps in winter (vineyard, cotton) costs less then; under a dome it keeps growing and pays the full rate."""
    if crop in CULTURES and CULTURES[crop]['winter_pause'] and at is not None and not dome:
        start, end = winter_window(at)
        if start <= at < end:
            return PLANTATION_WINTER_UPKEEP
    return PLANTATION_UPKEEP


def paused(hectare):
    """Whether a planting on this hectare sleeps through the winter: its culture does, and no dome covers it."""
    return CULTURES[hectare['crop']]['winter_pause'] and not hectare.get('dome')


def active_between(at, until, pause=True):
    """Growth seconds between two moments: the time outside dormancy when the planting sleeps in winter."""
    if not pause:
        return max(0, until - at)
    total = 0
    while at < until:
        start, end = winter_window(at)
        total += max(0, min(until, start) - at)
        at = end
    return total


def cycle_deadline(pause, at, active_seconds):
    """Count growth seconds only outside dormancy, keeping exact boundary deadlines."""
    if not pause:
        return at + active_seconds
    while active_seconds:
        start, end = winter_window(at)
        available = max(0, start - at)
        if active_seconds <= available:
            return at + active_seconds
        active_seconds -= available
        at = end
    return at


def new_cycle(spec, at, harvests, speed=1, farm=None, pause=None):
    pause = spec['winter_pause'] if pause is None else pause
    juvenile = spec['juvenile'] if harvests == 0 else 0
    seconds = duration(spec['seconds'] * (juvenile + 1), speed, farm)
    young_seconds = duration(spec['seconds'] * juvenile, speed, farm) if juvenile else 0
    maturity = YOUNG_PCT if harvests < YOUNG_HARVESTS else 100
    return dict(started_at=at, active_seconds=seconds, ready_at=cycle_deadline(pause, at, seconds),
                young_until=cycle_deadline(pause, at, young_seconds),
                season_seconds=spec['seconds'], winter_pause=pause,
                yield_qty=spec['yield_qty'], base_xp=spec['xp'] * XP_MULTIPLIER, maturity_pct=maturity)


def cycle_reward(cycle, quality=AUTO_QUALITY, yield_adjustment=0, festival_quality=0):
    """Quantity (half up) and base XP for the frozen cycle, before XP bonuses. ``festival_quality`` (the grape harvest festival)
    raises the quality of the quantity only: festivals never add experience (FARM_FESTIVALS_DESIGN.md)."""
    qty = (cycle['yield_qty'] * cycle['maturity_pct'] * (quality + festival_quality) * (100 + yield_adjustment)
           + 500_000) // 1_000_000
    xp = cycle['base_xp'] * quality // 100
    return qty, xp


def public_catalog():
    return dict(steps=STEPS, cultures=CULTURES, upkeep=PLANTATION_UPKEEP, auto_quality=AUTO_QUALITY, manual_work=True,
                dome=dict(cost=winter_dome.COST, goods=dict(winter_dome.GOODS)),
                humate=dict(item=HUMATE_ITEM, per_hectare=HUMATE_PER_HECTARE, bonus=HUMATE_BONUS),
                vintage=dict(crop=festivals.VINTAGE['crop'], quality=festivals.VINTAGE['quality']),
                winter_upkeep=PLANTATION_WINTER_UPKEEP,
                young_harvests=YOUNG_HARVESTS, young_pct=YOUNG_PCT, xp_multiplier=XP_MULTIPLIER)


def products_in_reach(farm):
    stock = farm['inventory']
    available = {spec['item'] for spec in CULTURES.values() if stock.get(spec['item'], 0) > 0}
    return available | {CULTURES[hectare['crop']]['item'] for hectare in farm.get('plantations', [])
                        if hectare['harvests'] > 0}


def _prune_ready(hectare):
    return hectare['harvests'] >= hectare.get('pruned_after', 0) + PRUNE_HARVESTS


def _prune_remaining(hectare):
    if 'pruned_after' not in hectare:
        return 0
    return max(0, hectare['pruned_after'] + PRUNE_HARVESTS - hectare['harvests'])


def owner_view(farm, now):
    result = []
    for hectare in farm.get('plantations', []):
        crop, cycle = hectare['crop'], hectare['cycle']
        state = 'empty'
        if cycle is not None:
            if now >= cycle['ready_at']:
                state = 'ready'
            elif cycle['winter_pause'] and winter_window(now)[0] <= now:
                state = 'winter'
            elif now < cycle.get('young_until', cycle['started_at']):
                state = 'young'
            else:
                state = 'growing'
        run = hectare.get('run')
        if run is not None and now >= run['expires_at']:
            run = None
        result.append(dict(id=hectare['id'], revision=hectare['revision'], crop=crop,
                           harvests=hectare['harvests'], state=state, dome='dome' in hectare,
                           ready_at=cycle['ready_at'] if cycle is not None else None,
                           run=plantation_game.public(run) if run else None,
                           prune_ready=_prune_ready(hectare), prune_remaining=_prune_remaining(hectare),
                           humate=cycle.get('humate_pct', 0) if cycle is not None else 0))
    return result


def vintage_view(farm, now):
    """«Праздник сбора винограда» for the plantations panel: its end, the quality bonus and the yearly gift, or None."""
    fest = festivals.vintage(now)
    if fest is None:
        return None
    return dict(ends_at=fest['ends_at'], quality=fest['quality'], gift=fest['item']['name'],
                got=festivals.vintage_got(farm, fest))


def _require_ripe(hectare, now):
    need(hectare['cycle'] is not None and hectare['cycle']['ready_at'] <= now,
         'not_ready', 'На плантации пока нет спелого урожая.')


def _harvest(farm, hectare, now, speed, quality, next_penalty):
    spec, ripe_cycle = CULTURES[hectare['crop']], hectare['cycle']
    harvests = hectare['harvests']
    adjustment = ((PRUNE_BONUS if _prune_remaining(hectare) else 0) + ripe_cycle.get('humate_pct', 0)
                  - hectare.get('harvest_penalty', 0))
    fest = festivals.vintage(now) if hectare['crop'] == festivals.VINTAGE['crop'] else None
    qty, xp = cycle_reward(ripe_cycle, quality, adjustment, fest['quality'] if fest else 0)
    from . import callings                                     # callings imports domain, which this module is loaded by
    qty += callings.extra(farm, 'breeder', {spec['item']: qty}, lambda: f'p:{hectare["id"]}:{harvests}').get(spec['item'], 0)
    cycle = new_cycle(spec, now, harvests + 1, speed, farm, paused(hectare))
    inventory(farm, {spec['item']: qty})
    progression.grant_xp(farm, xp, 'harvest', now, True, ripe_cycle['season_seconds'])
    market.count(farm, 'h:' + spec['item'], qty)
    hectare.update(harvests=harvests + 1, cycle=cycle)
    if next_penalty:
        hectare['harvest_penalty'] = next_penalty
    else:
        hectare.pop('harvest_penalty', None)
    hectare.pop('run', None)
    text = f'{ITEMS[spec["item"]]["name"]} ×{qty}, качество {quality}%'
    if fest is None:
        return text + '.'
    text += f' и +{fest["quality"]}% в праздник сбора винограда.'
    gift = festivals.grant_vintage(farm, fest)
    return text + (f' Праздничный подарок: «{gift}» — в коллекции праздников.' if gift else '')


def _fertilize(farm, hectare, now):
    cycle = hectare['cycle']
    need(cycle is not None, 'plantation_empty', 'На гектаре пока ничего не посажено.')
    need(now < cycle['ready_at'], 'plantation_ripe', 'Урожай уже созрел. Гумат вносят в новый сезон, после сбора.')
    need('humate_pct' not in cycle, 'plantation_fertilized', 'В этот сезон гумат уже внесён.')
    inventory(farm, {HUMATE_ITEM: HUMATE_PER_HECTARE}, -1)
    cycle['humate_pct'] = HUMATE_BONUS
    return f'Гумат внесён: урожай этого сезона +{HUMATE_BONUS}%.'


def _start_run(farm, hectare, op, now, command_id):
    need(type(op) is str and op in plantation_game.LIMITS, 'invalid_command', 'Некорректный вид работы.', 422)
    run = hectare.get('run')
    need(run is None or now >= run['expires_at'], 'plantation_run_open', 'На плантации уже начата работа.')
    if op == 'harvest':
        _require_ripe(hectare, now)
    else:
        need(_prune_ready(hectare), 'prune_not_ready', 'Плантация пока не готова к обрезке.')
    hectare['run'] = plantation_game.new_run(farm['id'], hectare, op, command_id, now)
    return 'Ручной сбор начат.' if op == 'harvest' else 'Обрезка начата.'


def _finish_run(farm, hectare, run_id, path, now, speed):
    run = hectare.get('run')
    need(run is not None and run['id'] == run_id and run['revision'] == hectare['revision'],
         'stale_plantation_run', 'Работа на плантации изменилась. Обнови ферму.')
    need(now < run['expires_at'], 'plantation_run_expired', 'Время вышло. Начни работу заново.')
    result = plantation_game.replay(run, path)
    if run['op'] == 'harvest':
        _require_ripe(hectare, now)
        harvest = _harvest(farm, hectare, now, speed, result['quality'], result['penalty'])
        if result['penalty']:
            harvest += f' Следующий урожай: −{result["penalty"]}% за промахи.'
        return f'Урожай собран: {harvest}'

    need(_prune_ready(hectare), 'prune_not_ready', 'Плантация пока не готова к обрезке.')
    del hectare['run']
    if not result['success']:
        return 'Не хватило точных срезов. Обрезку можно повторить.'
    hectare['pruned_after'] = hectare['harvests']
    return f'Обрезка завершена. Следующие {PRUNE_HARVESTS} урожая: +{PRUNE_BONUS}%.'


def _build_dome(farm, hectare, now):
    need(winter_dome.ready(farm), 'locked', 'Чертёж купола пока не собран.')
    need('dome' not in hectare, 'dome_built', 'Над этим гектаром купол уже стоит.')
    inventory(farm, winter_dome.GOODS, -1)
    pay(farm, winter_dome.COST)
    hectare['dome'] = int(now)
    cycle = hectare['cycle']
    if cycle is not None and cycle['winter_pause']:
        # Growth already done before the dome counts; what is left runs on without the winter stop.
        if now < cycle['ready_at']:
            done = active_between(cycle['started_at'], now)
            young = cycle.get('young_until', cycle['started_at'])
            if young > now:
                cycle['young_until'] = now + max(0, active_between(cycle['started_at'], young) - done)
            cycle['ready_at'] = now + max(0, cycle['active_seconds'] - done)
        cycle['winter_pause'] = False
    return 'Над гектаром поставлен зимний купол: здесь растут и зимой.'


def apply(farm, kind, data, now, speed, command_id):
    if kind == 'buy_plantation':
        step = number(data['step'], high=len(STEPS))
        spec = STEPS[step]
        owned = len(farm.get('plantations', []))
        previous = STEP_ENDS[step - 2] if step > 1 else 0
        need(owned <= previous, 'already_owned', 'Эта земля уже куплена.')
        need(owned == previous, 'plantation_step', 'Сначала купи предыдущий участок плантации.')
        need(level(farm['xp']) >= spec['level'], 'locked', f'Нужен уровень {spec["level"]}.')
        pay(farm, spec['cost'])
        farm.setdefault('plantations', []).extend(
            dict(id=n, revision=0, crop=None, harvests=0, cycle=None)
            for n in range(owned + 1, owned + spec['ha'] + 1)
        )
        return f'Куплена земля для плантации: {spec["ha"]} га.'

    hectare = find(farm.get('plantations', []), number(data['plantation'], high=MAX_HECTARES))
    if kind != 'plantation_finish':
        need(type(data['revision']) is int and hectare['revision'] == data['revision'],
             'stale_object', 'Плантация изменилась. Обнови ферму.')
    if kind == 'plantation_start':
        text = _start_run(farm, hectare, data['op'], now, command_id)
    elif kind == 'plantation_finish':
        text = _finish_run(farm, hectare, data['run'], data['path'], now, speed)
    elif kind == 'plant_plantation':
        need(hectare['crop'] is None, 'plantation_occupied', 'Сначала выкорчуй старую посадку.')
        crop = data['crop']
        spec = named(CULTURES, crop)
        need(level(farm['xp']) >= spec['level'], 'locked', f'Нужен уровень {spec["level"]}.')
        pay(farm, spec['cost'])
        hectare['crop'] = crop
        hectare['cycle'] = new_cycle(spec, now, 0, speed, farm, paused(hectare))
        text = f'Посадка завершена. Культура: {spec["name"]}.'
    elif kind == 'build_dome':
        text = _build_dome(farm, hectare, now)
    elif kind == 'fertilize_plantation':
        text = _fertilize(farm, hectare, now)
    elif kind == 'uproot_plantation':
        need(hectare['crop'] is not None, 'plantation_empty', 'На гектаре пока ничего не посажено.')
        hectare.update(crop=None, cycle=None, harvests=0)
        for key in ('run', 'pruned_after', 'harvest_penalty'):
            hectare.pop(key, None)
        text = 'Посадка выкорчевана. Можно посадить новую культуру.'
    else:
        _require_ripe(hectare, now)
        text = 'Бригада собрала урожай: ' + _harvest(farm, hectare, now, speed, AUTO_QUALITY, 0)
    hectare['revision'] += 1
    return text


def validate(farm):
    def valid(condition):
        need(condition, 'invalid_plantations', 'Некорректное состояние плантаций.', 500)

    hectares = farm.get('plantations', [])
    valid(type(hectares) is list and len(hectares) in (0, *STEP_ENDS))
    for n, hectare in enumerate(hectares, 1):
        valid(type(hectare) is dict and {'id', 'revision', 'crop', 'harvests', 'cycle'} <= set(hectare))
        valid(type(hectare['id']) is int and hectare['id'] == n and
              type(hectare['revision']) is int and hectare['revision'] >= 0 and
              type(hectare['harvests']) is int and 0 <= hectare['harvests'] <= hectare['revision'])
        crop, cycle = hectare['crop'], hectare['cycle']
        if 'dome' in hectare:
            valid(type(hectare['dome']) is int and hectare['dome'] >= 0)
        if crop is None:
            valid(cycle is None and hectare['harvests'] == 0
                  and not {'run', 'pruned_after', 'harvest_penalty'} & set(hectare))
            continue
        valid(type(crop) is str and crop in CULTURES and type(cycle) is dict and
              type(cycle.get('winter_pause')) is bool and not (cycle['winter_pause'] and 'dome' in hectare) and
              all(type(cycle.get(k)) is int for k in ('started_at', 'ready_at', 'active_seconds')))
        valid(0 < cycle['active_seconds'] <= cycle['ready_at'] - cycle['started_at'] and
              all(type(cycle.get(k)) is int and cycle[k] > 0 for k in ('yield_qty', 'base_xp', 'season_seconds')) and
              type(cycle.get('maturity_pct')) is int and 0 < cycle['maturity_pct'] <= 100)
        if 'humate_pct' in cycle:
            valid(type(cycle['humate_pct']) is int and 0 < cycle['humate_pct'] <= 100)
        young_until = cycle.get('young_until', cycle['started_at'])
        valid(type(young_until) is int and cycle['started_at'] <= young_until <= cycle['ready_at'])
        if 'run' in hectare:
            valid(plantation_game.valid_run(hectare['run'], hectare['revision']))
        if 'pruned_after' in hectare:
            pruned_after = hectare['pruned_after']
            valid(type(pruned_after) is int and PRUNE_HARVESTS <= pruned_after <= hectare['harvests'])
        if 'harvest_penalty' in hectare:
            penalty = hectare['harvest_penalty']
            valid(type(penalty) is int and penalty in (5, 10, 15, 20) and hectare['harvests'] > 0)
