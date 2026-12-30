"""Put the local dev demo farm into a state worth looking at: level, coins, goods, plantation hectares, Alchemy notes.

Only for the dev database of the Docker stack: 127.0.0.1:55433/morning_quiz_dev from the host, or postgres:5432/morning_quiz_dev
inside a dev container (scripts/review_stand.py runs it there); refuses any other DSN.
The running Mini App reads the farm from the database, so a reload of the page shows the new state.

    python scripts/dev_farm_state.py --level 46 --coins 500000 --item wood=300 \
        --plantations empty,empty --notes glasshouse
    python scripts/dev_farm_state.py --plantations vineyard@-1d,cotton_field@winter --notes none
    python scripts/dev_farm_state.py --level 34 --expeditions 10      # woad and madder beds open
    python scripts/dev_farm_state.py --trips flood_meadows=1,steppe_kurgan=1   # work on both lands open
    python scripts/dev_farm_state.py --farm <farm id> --level 34 --trips south_caravan=1   # a guest neighbour
    python scripts/dev_farm_state.py --level 36 --build dairy,teahouse,smokehouse,cannery      # workshops for new recipes
    python scripts/dev_farm_state.py --trip-age steppe_kurgan=0.3     # the cart of a trip under way a third of the road out
    python scripts/dev_farm_state.py --farm <neighbour> --ripe-beds --reset-daily --item wheat=40    # a neighbour to steal from
    python scripts/dev_farm_state.py --reset-finds --duck 6 --item bread=3   # today's finds back, one feeding before the ducklings
    python scripts/dev_farm_state.py --login-days 29             # today's gift waits; the claim brings the plaque
    python scripts/dev_farm_state.py --login-days 365 --reset-shop   # «Лавка Филиныча» with enough feathers, nothing bought
    python scripts/dev_farm_state.py --rows --reset-rows --level 30 --coins 50000   # the residents' stalls open, nothing bought today
    python scripts/dev_farm_state.py --village stalls=done,tavern=legacy --reset-help   # the tavern pit as frozen before the goods cap
    python scripts/dev_farm_state.py --village stalls=done,tavern=done,greenhouse=working   # the tavern open, the crew at the greenhouse
    python scripts/dev_farm_state.py --camps flood_meadows=2:9 --star flood_meadows=4/1   # «Карта звездочёта»: chapters 2-4 to read
    python scripts/dev_farm_state.py --star all=4/4 --star-finale   # every sheet given, the finale read (the globe, the trail)
    python scripts/dev_farm_state.py --fest flood_meadows=2      # «События земель» (stand up with --date 2027-07-06): third task
    python scripts/dev_farm_state.py --festival-goods all --build fest_ny_fir,fest_ny_sleigh   # the fair's goods owned (--date 2026-12-31)
    python scripts/dev_farm_state.py --santa-wins 1              # «Битва с Сантой»: battle 2 open (battle 3 from --date 2026-12-31)
    python scripts/dev_farm_state.py --level 61 --calling none    # «Призвания»: the choice waits
    python scripts/dev_farm_state.py --level 61 --calling breeder:4 # rank 4 of the breeder, part way to rank 5
    python scripts/dev_farm_state.py --calling dyer:6,breeder:2   # dyer rank 6 with the breeder as the second calling
    python scripts/dev_farm_state.py --level 78 --kombinat built=canning,dairy,textile   # «Заводская слобода»: all three lines
    python scripts/dev_farm_state.py --kombinat shift=1 --kombinat wagon=0.15   # the shifts done, the wagon leaving for the city
    python scripts/dev_farm_state.py --kombinat wagon=0.02:cheese_head_box      # the order's cheese on the village's train
    python scripts/dev_farm_state.py --level 60 --coop built=elevator,garage --coop frame=mill   # «Кооператив»: founded, the mill a frame
    python scripts/dev_farm_state.py --coop built=elevator,mill,garage --coop barn=wheat:600 --coop sacks=fine_flour:4 --coop lines=fine_flour:0.4,groats_millet:1 --coop truck=0.12
    python scripts/dev_farm_state.py --coop none                  # out of the cooperative (its row stays)

Plantation spec: ``empty`` or ``<culture>[@<when>]``; ``when`` is ``now``, ``winter`` (a day before the coming
winter) or an offset like ``-3d``. ``--camps`` sets a resident's camp stage and friendship points (``LAND=CAMP:REP``); ``--star`` the chapters open and
read on a land (``LAND=CH/READ``, ``all`` for every land; a land with chapters gets a finished camp). ``--notes`` takes Alchemy bridge keys (``dyeworks``, ``glasshouse``), ``all``
or ``none``; a named bridge gets every note learned. ``--build`` puts each named building that the farm does not have yet
on the first free spot through the game's own ``build`` command (level, land and the object limit are checked as for the
player; the price is paid from the coins after ``--coins``).
"""
import argparse
import asyncio
import json
import sys
import time
import uuid
from pathlib import Path
from urllib.parse import urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import asyncpg  # noqa: E402

from application import farm_santa_battle  # noqa: E402
from qw_farm import alchemy_notes, callings, catalog, coop, expeditions, festivals, kombinat, land_fests, land_guides, plantations, star_map  # noqa: E402
from qw_farm.integration import dev_clock  # noqa: E402
from qw_farm.domain import FarmError, apply, validate_state  # noqa: E402

DSN = 'postgresql://mqb_dev:local-development-only@127.0.0.1:55433/morning_quiz_dev'
DEMO_USER = '900000000091'
DAY = 86400


def planted_at(when, now):
    if when in ('', 'now'):
        return now
    if when == 'winter':
        return plantations.winter_window(now)[0] - DAY
    if when.endswith('d'):
        return now + int(float(when[:-1]) * DAY)
    raise SystemExit(f'unknown plantation time: {when}')


def hectares(spec, now):
    result = []
    for n, item in enumerate(filter(None, spec.split(',')), start=1):
        crop, _, when = item.partition('@')
        if crop == 'empty':
            result.append(dict(id=n, revision=1, crop=None, harvests=0, cycle=None))
            continue
        if crop not in plantations.CULTURES:
            raise SystemExit(f'unknown culture: {crop}; known: {", ".join(plantations.CULTURES)}')
        hectare = dict(id=n, revision=1, crop=crop, harvests=0)
        hectare['cycle'] = plantations.new_cycle(plantations.CULTURES[crop], planted_at(when, now), 0,
                                                 pause=plantations.paused(hectare))
        result.append(hectare)
    if result and len(result) not in plantations.STEP_ENDS:
        raise SystemExit(f'hectares come in land steps: {", ".join(map(str, plantations.STEP_ENDS))}')
    return result


def build(farm, types, now):
    """Each missing building of ``types`` on the first free spot, row by row, through the ``build`` command."""
    for typ in types:
        if typ not in catalog.BUILDINGS:
            raise SystemExit(f'unknown building: {typ}')
        if any(o['type'] == typ for o in farm['objects']):
            continue
        c = catalog.BUILDINGS[typ]
        for y in range(farm['size'] - c['h'] + 1):
            done = False
            for x in range(farm['size'] - c['w'] + 1):
                try:
                    apply(farm, farm, 'build', dict(type=typ, x=x, y=y), now, str(uuid.uuid4()))
                    done = True
                    break
                except FarmError as e:
                    if e.code != 'occupied':
                        raise SystemExit(f'{typ}: {e.code} {e}')
            if done:
                break
        else:
            raise SystemExit(f'{typ}: no free spot on the land')


def apply_notes(farm, keys, now):
    bridges = {bridge.key: bridge for bridge in alchemy_notes.bridges()}
    wanted = set(bridges) if keys == ['all'] else set() if keys == ['none'] else set(keys)
    if wanted - set(bridges):
        raise SystemExit(f'unknown notes: {", ".join(sorted(wanted - set(bridges)))}; known: {", ".join(bridges)}')
    for key, bridge in bridges.items():
        farm.pop(key, None)
        if key in wanted:
            bridge.learn(farm, set(bridge.unlock_of), now)


def _pairs(val):
    """'wheat:600,barley:40' -> {'wheat': 600, 'barley': 40}"""
    out = {}
    for spec in val.split(','):
        k, _, q = spec.partition(':')
        out[k] = int(q)
    return out


async def apply_coop(conn, farm, fid, name, pairs, now):
    """«Кооператив»: the farm founds one if it has none (its row in system_states, as coop_found writes it), then
    built=B,... (paid in full), frame=B,... (the coins in, the goods not: the frame stands), barn=GRAIN:Q,... and
    sacks=SACK:Q,... (replace what is there), lines=SACK:SHARE,... (the mill's batches as if SHARE of their time had passed;
    1 = done), truck=SHARE (today's first order on the road) or truck=none; none: the farm leaves (the row stays)."""
    if pairs == ['none']:
        farm.pop('cooperative', None)
        return
    st, mirror = None, farm.get('cooperative')
    if mirror:
        raw = await conn.fetchval('select payload from system_states where key=$1', coop.key_of(mirror['id']))
        st = json.loads(raw) if isinstance(raw, str) else raw
    fresh = st is None
    if fresh:
        cid = uuid.uuid4()
        st = coop.blank(cid, f'Кооператив «{name or "Ферма"}»', now)
        st['members'][fid] = {'joined_at': now, 'name': name or 'Ферма'}
        farm['cooperative'] = {'id': str(cid)}
    for pair in pairs:
        key, _, val = pair.partition('=')
        if key in ('built', 'frame'):
            for b in val.split(','):
                if b not in coop.BUILDINGS:
                    raise SystemExit(f'not a coop building: {b}')
                spec = coop.BUILDINGS[b]
                st['build'][b] = dict(coins=spec['coins'], goods=dict(spec['goods']) if key == 'built' else {})
                if coop.stage(st, b) != (2 if key == 'built' else 1):
                    raise SystemExit(f'{b}: the coins alone do not raise the frame')
        elif key in ('barn', 'sacks'):
            got = _pairs(val) if val else {}
            known = coop.GRAINS if key == 'barn' else coop.SACKS
            if set(got) - set(known):
                raise SystemExit(f'--coop {key}: unknown {", ".join(sorted(set(got) - set(known)))}; known: {", ".join(known)}')
            st[key] = got
        elif key == 'lines':
            span, st['lines'] = coop.batch_seconds(st), []
            for spec in filter(None, val.split(',')):
                sack, _, share = spec.partition(':')
                if sack not in coop.SACKS or len(st['lines']) >= coop.LINES:
                    raise SystemExit(f'--coop lines: up to {coop.LINES} of {", ".join(coop.SACKS)}')
                started = int(now - span * float(share))
                st['lines'].append(dict(sack=sack, started=started, ready_at=started + span, by=fid))
        elif key == 'truck' and val == 'none':
            st['truck'] = None
        elif key == 'truck':
            o = coop.orders(st, coop.moscow_day(now))[0]
            left = int(now - o['seconds'] * float(val))
            st['truck'] = dict(order=o['id'], city=o['city'], sack=o['sack'], qty=o['qty'], pay=o['pay'], left_at=left,
                               back_at=left + o['seconds'], by=fid)
        else:
            raise SystemExit(f'--coop takes built=, frame=, barn=, sacks=, lines=, truck= or none, not {key}')
    payload = json.dumps(st, ensure_ascii=False)
    if fresh:
        await conn.execute('insert into system_states (key, payload) values ($1, $2::json)', coop.key_of(st['id']), payload)
    else:
        await conn.execute('update system_states set payload=$2::json, updated_at=now() where key=$1', coop.key_of(st['id']), payload)


async def main(args):
    url = urlsplit(args.dsn)
    if (url.hostname, url.port, url.path) not in {('127.0.0.1', 55433, '/morning_quiz_dev'), ('postgres', 5432, '/morning_quiz_dev')}:
        raise SystemExit('only the dev database of the Docker stack (127.0.0.1:55433 or postgres:5432, morning_quiz_dev) is allowed')
    now = int(dev_clock(time.time)())   # the stand's day (QW_FARM_DEV_DATE inside the dev container)
    conn = await asyncpg.connect(args.dsn)
    try:
        if args.farm:                      # any farm of the dev database, e.g. a guest neighbour for a joint check
            row = await conn.fetchrow('select id, payload, xp, coins, revision, name from farm_states where id::text=$1', args.farm)
        else:
            account = await conn.fetchval('select account_id from account_identities where provider_subject=$1', args.user)
            if account is None:
                raise SystemExit(f'no account for {args.user}; open the Mini App once to create it')
            row = await conn.fetchrow('select id, payload, xp, coins, revision, name from farm_states where account_id=$1', account)
        if row is None:
            raise SystemExit('the demo player has no farm yet; open the farm once')
        farm = json.loads(row['payload']) if isinstance(row['payload'], str) else dict(row['payload'])
        xp = catalog.LEVELS[args.level - 1] if args.level else row['xp']
        coins = row['coins'] if args.coins is None else args.coins
        for item in args.item:
            name, _, qty = item.partition('=')
            if name not in catalog.ITEMS:
                raise SystemExit(f'unknown item: {name}')
            farm.setdefault('inventory', {})[name] = int(qty)
        if args.plantations is not None:
            farm['plantations'] = hectares(args.plantations, now)
        if args.notes:
            apply_notes(farm, args.notes.split(','), now)
        if args.expeditions is not None:   # woad and madder beds open after catalog.BED_EXPEDITIONS of them
            st = farm.setdefault('expeditions', expeditions.blank())
            st['trips'] = {'flood_meadows': args.expeditions} if args.expeditions else {}
        if args.trips:                     # expeditions per land: work on a land opens after the first one (§4а.2)
            st = farm.setdefault('expeditions', expeditions.blank())
            for pair in args.trips.split(','):
                route, _, n = pair.partition('=')
                if catalog.ROUTES.get(route, {}).get('kind') != 'expedition':
                    raise SystemExit(f'not an expedition: {route}')
                st['trips'][route] = int(n)
        for pair in args.kombinat:         # «Заводская слобода»: built lines, the running shifts aged, the wagon or the truck on a run
            key, _, val = pair.partition('=')
            st = farm.setdefault(kombinat.KEY, kombinat.blank())
            if key == 'built':
                for line in val.split(','):
                    if line not in kombinat.LINES:
                        raise SystemExit(f'not a factory line: {line}')
                    paid, goods = kombinat.cost(farm, line)
                    st['build'][line] = dict(coins=paid, goods=dict(goods))
            elif key == 'shift':
                for ln in st['lines'].values():
                    sh = ln['shift']
                    if sh:
                        span = sh['done_at'] - sh['started_at']
                        sh['started_at'] = int(now - span * float(val))
                        sh['done_at'] = sh['started_at'] + span
            elif key in ('wagon', 'truck'):
                span = kombinat.WAGON_RUN if key == 'wagon' else kombinat.TRUCK_RUN
                share, _, box = val.partition(':')   # wagon=SHARE:BOX — the order's box on the village's train
                if box and (key != 'wagon' or box not in kombinat.BOX_LINE):
                    raise SystemExit(f'not a box of the factory land for the wagon: {box}')
                left = int(now - span * float(share))
                st[key] = dict(left_at=left, back_at=left + span, **({'item': box} if box else {}))
            else:
                raise SystemExit(f'--kombinat takes built=, shift=, wagon= or truck=, not {key}')
        for pair in args.trip_age:         # an active trip as if this share of its time had passed (1 = back and waiting)
            route, _, share = pair.partition('=')
            trips = [t for t in farm.get('trips', []) if t['route'] == route]
            if not trips:
                raise SystemExit(f'no active trip on {route}')
            for t in trips:
                span = t['ready_at'] - t['started_at']
                t['started_at'] = now - span * float(share)
                t['ready_at'] = t['started_at'] + span
        for pair in args.camps:            # a resident's camp stage and friendship points
            land, _, spec = pair.partition('=')
            camp, _, rep = spec.partition(':')
            if land not in land_guides.GUIDES:
                raise SystemExit(f'not a far land: {land}')
            e = farm.setdefault(land_guides.KEY, {}).setdefault(land, dict(camp=0, rep=0, day=None))
            e.update(camp=int(camp), rep=int(rep or e['rep']))
        for pair in args.star:             # «Карта звездочёта»: chapters open / read on a land
            land, _, spec = pair.partition('=')
            ch, _, read = spec.partition('/')
            for one in (star_map.STORY if land == 'all' else [land]):
                if one not in star_map.STORY:
                    raise SystemExit(f'not a far land: {one}')
                g = farm.setdefault(land_guides.KEY, {}).setdefault(one, dict(camp=0, rep=0, day=None))
                g['camp'] = 2
                st = farm.setdefault(star_map.KEY, dict(lands={}, finale=False))
                st['lands'][one] = dict(ch=int(ch), read=int(read or 0))
                farm.setdefault('expeditions', expeditions.blank())['trips'].setdefault(one, 1)   # the resident is met
        for pair in args.fest:             # «События земель»: the chain of the land's festival going on the stand's day
            land, _, spec = pair.partition('=')
            step, _, gift = spec.partition(':')
            cur = festivals.current(now)
            if land not in land_fests.FESTS or not cur or cur['id'] != land_fests.FESTS[land]:
                raise SystemExit(f'the festival of {land} does not go on this day; start the stand with --date in its window')
            farm.setdefault(land_guides.KEY, {}).setdefault(land, dict(camp=0, rep=0, day=None))['camp'] = 2
            farm.setdefault('expeditions', expeditions.blank())['trips'].setdefault(land, 1)
            farm.setdefault(land_fests.KEY, {})[land] = dict(key=cur['key'], step=int(step), gift=gift == 'gift')
        if args.festival_goods:            # everything of the fair is owned, or nothing; what stood on the farm is put away
            cur = festivals.current(now)
            if not cur:
                raise SystemExit('no festival goes on this day; start the stand with --date in its window')
            goods = festivals.content(cur['id'])['goods'] if args.festival_goods == 'all' else []
            farm.setdefault('festivals', {})[cur['key']] = dict(
                tasks={t['id']: 1 for t in festivals.content(cur['id'])['tasks']} if goods else {},
                bought={g['id']: 1 for g in goods if festivals.for_sale(g)}, keepsake=bool(goods),
                rewards={g['id']: 1 for g in goods if g['source'] not in ('fair', 'keepsake')})
            farm['objects'] = [o for o in farm['objects'] if not catalog.BUILDINGS.get(o['type'], {}).get('festival')]
        if args.santa_wins is not None:    # «Битва с Сантой»: the first N battles won, the next one open when its date has come
            cur = farm_santa_battle.open_festival(now)
            if not cur:
                raise SystemExit('the New Year battle is not on this day; start the stand with --date in its window')
            wins = max(0, min(3, args.santa_wins))
            farm.setdefault('village_games', {})[farm_santa_battle.GAME] = dict(
                farm_santa_battle.blank(cur['key']), best=[1] * wins + [0] * (3 - wins), rounds=[8] * wins + [0] * (3 - wins), fights=wins)
        if args.calling == 'none':        # «Призвания»: no calling chosen yet
            farm.pop(callings.KEY, None)
        elif args.calling:                 # MAIN:RANK[,SECOND:RANK]; a rank is shown 40 % of the way to the next one
            ids = []
            st = dict(main=None, second=None, points={}, season=None)
            for spec in args.calling.split(','):
                cid, _, r = spec.partition(':')
                if cid not in callings.IDS:
                    raise SystemExit(f'unknown calling {cid}; one of {", ".join(callings.IDS)}')
                r = max(1, min(10, int(r or 1)))
                lo, hi = callings.RANKS[r - 1], callings.RANKS[r] if r < 10 else callings.RANKS[9] + callings.STAR
                st['points'][cid] = (lo + (hi - lo) * 2 // 5) * 100
                ids.append(cid)
            st['main'], st['second'] = ids[0], (ids[1] if len(ids) > 1 else None)
            farm[callings.KEY] = st
        if args.boons == 'none':           # «Призвания», stage 2: no grease running, the house without carved frames
            farm.pop(callings.BOONS, None)
        if args.star_finale is not None:
            farm.setdefault(star_map.KEY, dict(lands={}, finale=False))['finale'] = args.star_finale
        if args.harvests is not None:
            farm.setdefault('stats', {})['harvests'] = args.harvests
        if args.ripe_beds:                 # a neighbour's beds to steal from in a frame check
            for obj in farm.get('objects', []):
                if obj.get('type') == 'plot':
                    obj['crop'] = dict(id='wheat', planted_at=now - 60, ready_at=now - 1, yield_qty=3, xp=2, helped=False,
                                       version=catalog.VERSION, cost=0, gift=0)
                    obj['revision'] = obj.get('revision', 0) + 1
        if args.reset_daily:
            farm['daily'] = {'day': now // 86400, 'counts': {}}
        if args.reset_finds:               # today's finds and the duck's meal forgotten: the finds and «Покормить» are back
            farm.pop('finds', None)
            if 'duck' in farm:
                farm['duck']['day'] = -1
        if args.duck is not None:          # the duck fed this many times in all (7 brings the ducklings)
            farm['duck'] = {'day': (farm.get('duck') or {}).get('day', -1), 'total': args.duck}
        if args.login_days is not None:    # «Неделя Филиныча»: N days claimed, today's gift not yet (29 shows the plaque next)
            farm['login_week'] = {'day': -1, 'total': args.login_days}
        if args.reset_shop:                # «Лавка Филиныча»: the purchases undone, the feathers back, the bought decor gone
            owner = await conn.fetchval('select account_id from farm_states where id=$1', row['id'])
            await conn.execute("delete from feather_events where account_id=$1 and key like 'shop:%'", owner)
            farm.pop('feather_shop', None)
            farm['objects'] = [o for o in farm.get('objects', []) if not catalog.BUILDINGS.get(o['type'], {}).get('shop')]
        if args.rows:                      # «Торговые ряды» built: the village's stalls project done (the mirror refreshes on the visit)
            await conn.execute("""insert into farm_village_projects (id, status, stage, need, got, speedup, fund_speed, version)
                                  values ('stalls', 'done', 2, '{}', '{}', 0, 0, 0)
                                  on conflict (id) do update set status='done', stage=2, version=farm_village_projects.version+1""")
        for spec in filter(None, (args.village or '').split(',')):   # a village project's state (construction.py)
            pid, _, state = spec.partition('=')
            values = VILLAGE_STATES.get(state)
            if pid not in ('stalls', 'tavern', 'greenhouse', 'fairground', 'road') or values is None:
                raise SystemExit(f'bad --village {spec}: PROJECT={"|".join(VILLAGE_STATES)}')
            values = dict(values, work_until=now + 86400 if state == 'working' else None)
            await conn.execute("""insert into farm_village_projects (id, status, stage, need, got, work_until, speedup, fund_speed, version)
                                  values ($1, $2, $3, $4::jsonb, $5::jsonb, $6, 0, 0, 0)
                                  on conflict (id) do update set status=$2, stage=$3, need=$4::jsonb, got=$5::jsonb, work_until=$6,
                                  speedup=0, fund_speed=0, version=farm_village_projects.version+1""",
                               pid, values['status'], values['stage'], json.dumps(values['need']), json.dumps(values['got']),
                               values['work_until'])
        for pid in filter(None, (args.honor or '').split(',')):     # the third tier of the help to a village building
            account = await conn.fetchval('select account_id from farm_states where id=$1', row['id'])
            await conn.execute("""insert into farm_village_contribs (project_id, account_id, farm_id, value, share_bp, tier, updated_at)
                                  values ($1, $2, $3, 1000, 10000, 3, $4)
                                  on conflict (project_id, account_id) do update set tier=3""", pid, account, row['id'], int(now))
        if args.reset_help:                # «Помочь бригаде»: the three-hour rest forgotten
            farm.pop('village_help', None)
        if args.fair_goods:                # three goods of this week's fair theme: the dearest, a middle one, the cheapest
            from qw_farm import fair_weekend, progression
            items = fair_weekend.theme_items(fair_weekend.theme(fair_weekend.week_of(progression.moscow_day(now)))[0])
            for k, q in ((items[-1], 2), (items[len(items) // 2], 3), (items[0], 5)):
                farm['inventory'][k] = farm['inventory'].get(k, 0) + q
        if args.reset_fair:                # «Ярмарка выходного дня» and the tray of the day: entered and served again
            farm.pop('fair_week', None)
            if isinstance(farm.get('tavern'), dict):
                farm['tavern'].pop('puzzle_day', None)
        if args.reset_rows:                # the residents' stalls: today's purchases forgotten (every good back to ten)
            farm.pop('rows_market', None)
        if args.build:                     # through the game's command, on the farm as the app sees it (persistence.unpack)
            cols = dict(id=str(row['id']), coins=coins, xp=xp, revision=row['revision'], name=row['name'])
            keep = {k: farm[k] for k in cols if k in farm}
            farm.update(cols)
            build(farm, args.build.split(','), now)
            coins = farm['coins']
            for k in cols:
                if k in keep:
                    farm[k] = keep[k]
                else:
                    del farm[k]
        if args.coop:
            await apply_coop(conn, farm, str(row['id']), row['name'], args.coop, now)
        validate_state(dict(farm, xp=xp, coins=coins))
        await conn.execute('update farm_states set payload=$1::jsonb, xp=$2, coins=$3, revision=revision+1 where id=$4',
                           json.dumps(farm, ensure_ascii=False), xp, coins, row['id'])
        print(f'farm {row["id"]}: level {catalog.full_level(xp)}, {coins} coins, '
              f'{len(farm.get("plantations", []))} ha, notes {[k for k in alchemy_notes.keys() if k in farm]}')
    finally:
        await conn.close()


# --village: done (open), soon, working (stage 0, a day of work left), legacy (the stage frozen before the goods cap of
# 2026-12-13: the sandbox's tavern pit; the first visit shrinks it)
VILLAGE_STATES = dict(
    done=dict(status='done', stage=2, need={}, got={}),
    soon=dict(status='soon', stage=0, need={}, got={}),
    working=dict(status='working', stage=0, need={'wood': 40, 'coins': 100}, got={'wood': 40, 'coins': 100, '_sized': 1}),
    legacy=dict(status='collecting', stage=0, need={'wood': 1146, 'coins': 7640}, got={}),
)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--dsn', default=DSN)
    parser.add_argument('--user', default=DEMO_USER, help='Telegram id of the dev player')
    parser.add_argument('--farm', help='farm id instead of the dev player (a guest farm, a second player)')
    parser.add_argument('--level', type=int)
    parser.add_argument('--coins', type=int)
    parser.add_argument('--item', action='append', default=[], metavar='ITEM=QTY')
    parser.add_argument('--plantations', metavar='SPEC,...')
    parser.add_argument('--notes', metavar='KEY,...|all|none')
    parser.add_argument('--expeditions', type=int, metavar='N', help='expeditions the farm has come back from (0 clears them)')
    parser.add_argument('--build', metavar='TYPE,...', help='buildings to put on the farm if missing, e.g. dairy,teahouse')
    parser.add_argument('--trips', metavar='ROUTE=N,...', help='expeditions per land, e.g. flood_meadows=1,steppe_kurgan=1')
    parser.add_argument('--trip-age', action='append', default=[], metavar='ROUTE=SHARE',
                        help='an active trip as if SHARE of its time had passed, e.g. steppe_kurgan=0.3 (1 = back, waiting to be unloaded)')
    parser.add_argument('--kombinat', action='append', default=[], metavar='KEY=VALUE',
                        help='«Заводская слобода»: built=LINE,... (paid in full), shift=SHARE (the running shifts as if SHARE of '
                             'their time had passed; 1 = done), wagon=SHARE[:BOX] or truck=SHARE (a run under way; BOX = the order on the train)')
    parser.add_argument('--coop', action='append', default=[], metavar='KEY=VALUE',
                        help='«Кооператив» (founded if missing): built=B,... (paid in full), frame=B,... (the frame stands), '
                             'barn=GRAIN:Q,..., sacks=SACK:Q,..., lines=SACK:SHARE,... (batches milling), truck=SHARE|none (a run under way), none (leave)')
    parser.add_argument('--harvests', type=int, metavar='N', help='harvests counted on the farm (mischief opens after 4)')
    parser.add_argument('--ripe-beds', action='store_true', help='every bed gets ripe wheat (3 pieces), nothing stolen from it yet')
    parser.add_argument('--reset-daily', action='store_true', help='forget today\'s per-day limits (theft, pranks, help, gifts)')
    parser.add_argument('--reset-finds', action='store_true', help='forget today\'s finds and the duck\'s meal (the finds and feeding come back)')
    parser.add_argument('--login-days', type=int, metavar='N', help='«Неделя Филиныча»: N gift days claimed, today\'s gift waiting')
    parser.add_argument('--reset-shop', action='store_true', help='«Лавка Филиныча»: undo every purchase (feathers back, bought decor removed)')
    parser.add_argument('--rows', action='store_true', help='«Торговые ряды» built in the village: the residents\' stalls open')
    parser.add_argument('--reset-rows', action='store_true', help='the residents\' stalls: forget today\'s purchases')
    parser.add_argument('--village', metavar='PROJECT=STATE,...', help='village projects: done, soon, working or legacy (the pre-cap need)')
    parser.add_argument('--honor', metavar='PROJECT,...', help='the third tier («Почётный строитель») of the farm at these village projects')
    parser.add_argument('--reset-help', action='store_true', help='«Помочь бригаде»: forget the three-hour rest')
    parser.add_argument('--fair-goods', action='store_true', help='three goods of this week\'s fair theme (dearest, middle, cheapest)')
    parser.add_argument('--reset-fair', action='store_true', help='the weekend fair\'s entry and the tray of the day forgotten')
    parser.add_argument('--duck', type=int, metavar='N', help='the duck fed N times in all (7 or more: ducklings on the pond)')
    parser.add_argument('--camps', action='append', default=[], metavar='LAND=CAMP:REP', help='a resident\'s camp stage 0-2 and friendship points')
    parser.add_argument('--star', action='append', default=[], metavar='LAND=CH/READ', help='«Карта звездочёта»: chapters open / read (LAND may be all)')
    parser.add_argument('--fest', action='append', default=[], metavar='LAND=STEP[:gift]',
                        help='«События земель»: the chain step 0-3 of the land whose festival goes now (:gift = the gift owned)')
    parser.add_argument('--festival-goods', choices=['all', 'none'], help='every item of the festival going on the stand\'s day owned (or none), the decor put away')
    parser.add_argument('--santa-wins', type=int, metavar='N', help='«Битва с Сантой»: the first N battles won, so the next one is open (0-3)')
    parser.add_argument('--calling', metavar='MAIN:RANK[,SECOND:RANK]|none', help='«Призвания»: the chosen callings and their ranks (none: the choice waits)')
    parser.add_argument('--boons', choices=['none'], help='«Призвания», stage 2: forget the grease and the carved frames on the house')
    parser.add_argument('--star-finale', action=argparse.BooleanOptionalAction, default=None, help='the finale read (or --no-star-finale)')
    asyncio.run(main(parser.parse_args()))
