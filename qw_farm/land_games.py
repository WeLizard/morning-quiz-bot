"""Games of the far lands' short work routes: «Плетёнка» (weave), «Корень марены» (root), «Раскол» (split), «Сеть у косяка»
(shoal), «Перегон» (herd), «Шишкобой» (cones), «Звёздная карта» (stars) and «Вьюк на двоих» (pack).

Rules: docs/tasks/FARM_DYEWORKS_AND_ENDGAME.md §4а.2.  They plug into ``trip_games`` like the felling game: the plan comes from
sha256(seed) and is shipped to the client in ``trip.game.plan``; the server replays the log itself, integers only.  The client copy
of the replay is ``static/land_games.js`` (tests/js/farm_land_games.test.cjs checks it against tests/fixtures/farm_trip_games/land.json).

WEAVE.  A 4x4 grid of reed tiles; a tile is a mask of its ends (N=1, E=2, S=4, W=8).  The solution is a random spanning tree of
the grid with no node of degree 4; every tile is turned by a random number of quarters.  A tap turns a tile a quarter clockwise.
Log ``{v: 1, taps: [[ms, cell], ...]}``.  Woven = every end meets the end of its neighbour.  Taps after that are ignored.

ROOT.  A tree of beads (``{x, y, p}``, p = parent index, bead 0 is the stem at the surface) in a 1000 x 1400 field, plus circles
of hard soil.  Log ``{v: 1, strokes: [[[ms, x, y], ...], ...]}``.  A stroke that does not start near a collected bead does nothing.
A point collects every open bead (its nearest ancestor that is not lost is collected) within ``reach``.  Moving faster than
the soil allows tears the root: ``tear_loss`` beads down from the nearest open bead are lost and the stroke ends.  A finger far from the root ends the stroke without a loss.

SPLIT «Раскол» (§4а.4), the work at the «Каменный карьер».  A slab of 5 x 6 cells; the plan is cut by straight guillotine cuts
(each across a whole piece) into 5-6 blocks of the village's order and 1-2 waste pieces with a flaw.  The cut lines are the
veins, plus one false vein across a block.  Log ``{v: 1, cuts: [[ms, axis, line, t], ...]}``: axis 0 is a vertical line at
x = line, 1 a horizontal one at y = line; ``t`` is the row (column) that picks the piece the line crosses.  The cut splits that
piece along the whole line; it costs 1 wedge when veins cover the cut, else 2.  Every piece without a flaw whose size matches
an open block of the order counts; ``score = 1000 * matched area / order area``.

SHOAL «Сеть у косяка» (§4а.5), the work at the «Морское побережье».  A sea of 1000 x 1000 and five runs of a herring shoal:
each enters at a side and swims straight (``x0 + vx * t // 1000``), half of them turn once at ``turn`` ms onto ``vx2, vy2``.
Log ``{v: 1, throws: [[ms, x, y], ...]}``, one throw per run at most.  Run k starts at ``start``: 0 for the first, then the
landing of the last throw plus the haul, or the end of a run nobody threw at plus the haul.  A throw belongs to the run under
way; it is allowed from ``first_ms`` after the run starts up to the run's ``end``.  The net lands ``flight_ms`` later; the catch
of the run is 1000 when the shoal is within ``full`` of the net's centre then, 0 from ``zero``, linear between (integer sqrt).
``score = sum(weight * catch) // sum(weight)`` over the five runs.

HERD «Перегон» (§4а.6), the work at the «Горное пастбище».  A slope of 1000 x 1000 seen from above, seven yaks at the top, stone
walls across it at ``fences[:-1]`` with one gate each (``gaps``, centre x, width ``gap``) and the pen fence at ``fences[-1]``.  One
step every ``step_ms``; positions and speeds are in 1/``fx`` of a field unit.  The dog runs to the finger at ``dog_max`` per step
and jumps the walls.  A yak flees the dog within ``fear`` (three times less while it is stubborn, the plan's ``stubborn`` spans),
keeps to the herd when it is far from it or the whistle is on, keeps off its neighbours, wanders by the plan's ``wander`` vectors
when nothing scares it, slides a little downhill; walls stop it outside the gates; a yak through the gate of the pen fence is
penned and stays.  Log ``{v: 1, moves: [[ms, x, y], ...], whistles: [ms, ...], end: ms}``: the finger at step ``ms`` (strictly
increasing multiples of ``step_ms``), the whistles (at least ``whistle_gap`` apart), and the step the player handed the herd in.
The replay runs to ``end``, the limit, or until every yak is penned.  A yak scores a quarter per wall behind it and the whole in
the pen: ``score = 1000 * sum(stages) // (4 * yaks)``.

CONES «Шишкобой» (§4а.7), the work at the «Северная тайга».  A side view of 1000 x 1400: a cedar at x = 500 sways between the
plan's extremes ``ext`` ([ms, side, amp]); the колот strikes the trunk on a hit, at most every ``cool_ms``.  A hit within ``perfect``
ms of the nearest extreme knocks ``give[0]`` cones, within ``good`` ``give[1]``, else ``give[2]`` (needles only), never more than
are left of ``crown``.  Hit k launches the first n cones of ``hits[k]`` from the leaning crown ((500 + side * amp, y0) + jitter)
with speeds signed by the side; a hit that knocks cones also drops the plan's dry branch, if any.  One step every ``step_ms``;
positions in 1/``fx``.  The box runs to the finger at ``box_speed`` per step; a thing crossing ``rim`` within ``half_w`` of the
box is caught (a branch knocks one cone out), else it lies on the moss at ``ground``.  Log ``{v: 1, hits: [ms, ...], moves:
[[ms, x], ...], end: ms}`` (strictly increasing multiples of ``step_ms``).  The replay runs to ``end``, the limit, or until the
cedar is bare and nothing flies.  ``score = 1000 * caught // crown``.

STARS «Звёздная карта» (§4а.8), the work at the «Старая обсерватория».  Three rounds, one folk figure each (``STAR_FIGURES``:
points and lines, drawn by hand).  A round's sky is a disc of ``sky`` about the pole: the true copy of the figure (scaled, turned,
placed), a decoy (its mirror image, or a copy with one star moved or of another brightness) and filler stars, all at least ``gap``
apart and ``pole`` off the pole.  The sky turns ``spin`` tenths of a degree a second from ``a0``; that is only the look, the replay
works on star ids.  The pen: the first tap must be the round's ``start``; a tap on a star joined to the pen by an undrawn line of
the figure draws it, a tap on a lit star moves the pen there, anything else is a blot.  A round is done when every line is drawn;
the next round's taps come ``swap_ms`` later.  Log ``{v: 1, taps: [[ms, round, star], ...], end: ms}`` (taps at least ``tap_gap``
apart).  ``score = 1000 * lines // all lines - blot * blots``, not below 0.

PACK «Вьюк на двоих» (§4а.3), the joint work at the «Южный караван».  Not a ``trip_play`` game: two neighbours take turns, one
move per command (``expeditions`` ``pack_move``), and both farms keep the same copy of the game.  The plan is a pile of 14 bundles
(6 equal pairs and 2 spares, so a perfect load always exists).  A move ``[bundle, col]`` puts an untaken bundle into the lowest
free nest of column ``col`` (0 at the camel's side, 1 outer) of the mover's pannier: even moves are the inviter's (left, side 0),
odd moves the guest's (right, side 1).  Moves left when the work ends are made by the caravan master (``master_move``).
"""
from hashlib import sha256
import math

N, E, S, W = 1, 2, 4, 8
DIRS = ((N, 0, -1, S), (E, 1, 0, W), (S, 0, 1, N), (W, -1, 0, E))   # bit, dx, dy, opposite bit

WEAVE = dict(v=1, w=4, h=4, tap_gap=80, max_taps=200, limit_ms=90000, min_par=8, extra_pen=20, solved_floor=500,
             partial_max=400)
ROOT = dict(v=1, w=1000, h=1400, step=44, reach=44, stray=110, window_ms=100, soft=1500, hard=700, limit_ms=45000,
            sample_gap=15, max_strokes=20, max_points=2500, margin=200, tear_loss=4)
BONUS = 600                    # permille over the autopilot at score 1000: x1.0 .. x1.6, like the felling game
KINDS = ('weave', 'root', 'split', 'shoal', 'herd', 'cones', 'stars')   # played alone through ``trip_play``
# «Вьюк на двоих»: bundle kinds in a fixed order (the plan stores ids), weight and fragility; scoring parts in points
PACK_KINDS = (('saffron', 1, 0), ('dishes', 2, 1), ('silk', 2, 0), ('carpet', 3, 0), ('spice', 3, 0), ('oil', 4, 1), ('pot', 5, 0))
PACK = dict(v=1, cols=2, tiers=3, pairs=6, spares=2, tilt_span=12, even=600, low=250, low_pen=25, safe=150, crack_pen=75,
            kinds=[k for k, _, _ in PACK_KINDS], weight=[w for _, w, _ in PACK_KINDS], fragile=[f for _, _, f in PACK_KINDS])
PACK_MOVES = 2 * PACK['cols'] * PACK['tiers']                       # 12: six each
SPLIT = dict(v=1, w=5, h=6, max_dim=3, block_min=2, block_max=9, waste_max=2, leaves_min=6, leaves_max=8, blocks_min=5,
             cut_gap=150, limit_ms=60000, max_cuts=24, vein_cost=1, plain_cost=2)
SHOAL = dict(v=1, size=1000, runs=5, speed_min=180, speed_max=300, angle_max=35, turn_min=1600, turn_max=3000, bend_min=35,
             bend_max=70, y_min=200, y_max=800, x_in=30, stay_ms=4000, run_max=8000, first_ms=300, ripple_ms=500, dive_ms=1000,
             flight_ms=900, haul_ms=1200, radius=110, full=60, zero=170, limit_ms=60000, step_ms=50)
HERD = dict(v=1, size=1000, yaks=7, fences=[290, 480, 670, 840], gap=220, gap_min=180, gap_max=820, shift=300, start_y=[90, 190],
            fx=16, step_ms=50, limit_ms=60000, yak_r=30, fear=240, flee=40, coh=5, coh_far=70, whistle_coh=26, whistle_ms=1500,
            whistle_gap=5000, sep=36, wander=9, wander_ms=1000, downhill=1, damp=[7, 8], yak_max=11, dog_max=24, stubborn=[3, 5],
            stubborn_ms=[1500, 3000], fence_pad=24, dog0=[500, 20])
CONES = dict(v=1, w=1000, h=1400, fx=16, step_ms=50, limit_ms=45000, crown=45, cool_ms=1200, ext0=600, half=[650, 1000],
             amp=[60, 110], perfect=80, good=150, give=[3, 1, 0], rim=1270, ground=1340, half_w=70, box_speed=30, box0=500,
             box_x=[60, 940], y0=[[600, 640], [480, 520], [360, 400]], vy=[[-12, 12], [-82, -60], [-154, -130]], vx=[18, 90],
             back=25, g=28, branch=25, branch_vx=[0, 40], branch_vy=30, hits_max=40, jit=50)
STARS = dict(v=1, sky=440, pole=80, gap=66, fill=26, rounds=3, scale=[90, 110], move=[50, 70], mirror_min=30, limit_ms=60000,
             spin=15, tap_gap=150, swap_ms=600, blot=60, reach=60, max_taps=400)
# Folk figures of «Звёздная карта»: name, points [x, y, brightness 1..3] (neighbours at least 80 apart) and the lines between them.
# Every figure looks different from its mirror image (``mirror_min`` and more at the smallest scale).
STAR_FIGURES = {
    'kovsh': ('Ковш', [[-242, -71, 2], [-163, -88, 2], [-82, -68, 3], [0, -40, 2], [17, 60, 2], [131, 80, 3], [148, -17, 2]],
              [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 3]]),
    'kosa': ('Коса', [[-212, 150, 2], [-112, 62, 2], [-12, -25, 2], [87, -112, 3], [187, -75, 1], [250, 0, 1], [-62, 125, 1]],
             [[0, 1], [1, 6], [1, 2], [2, 3], [3, 4], [4, 5]]),
    'serp': ('Серп', [[-38, 152, 2], [-13, 76, 1], [-76, 0, 2], [-89, -89, 3], [-25, -164, 2], [76, -177, 1]],
             [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5]]),
    'los': ('Лось', [[-190, -51, 2], [-114, -76, 3], [0, -63, 2], [101, -89, 2], [139, -164, 1], [-101, 63, 1], [51, 51, 2]],
            [[4, 3], [3, 2], [2, 1], [1, 0], [1, 5], [2, 6]]),
    'gnezdo': ('Утиное гнездо', [[0, -110, 3], [100, -50, 2], [80, 60, 2], [-60, 90, 1], [-90, -30, 2], [-150, -110, 1]],
               [[0, 1], [1, 2], [2, 3], [3, 4], [4, 0], [4, 5]]),
    'kichigi': ('Кичиги', [[-90, -60, 3], [0, -40, 2], [90, -20, 3], [40, 50, 1], [80, 120, 2], [-30, 130, 1]],
                [[0, 1], [1, 2], [2, 3], [3, 4], [3, 5]]),
    'zhuravl': ('Журавль', [[-170, -100, 2], [-90, -60, 2], [0, 20, 3], [80, -20, 2], [160, -90, 1], [60, 140, 2]],
                [[0, 1], [1, 2], [2, 3], [3, 4], [2, 5]]),
    'sani': ('Сани', [[-144, -44, 2], [44, -44, 3], [67, 44, 2], [-122, 44, 2], [-166, 111, 1], [133, 111, 1], [211, 44, 1]],
             [[0, 1], [1, 2], [2, 3], [3, 0], [3, 4], [4, 5], [5, 6], [6, 2]]),
}


def public_rules():
    return dict(weave=dict(WEAVE), root=dict(ROOT), split=dict(SPLIT), shoal=dict(SHOAL), herd=dict(HERD), cones=dict(CONES), stars=dict(STARS), pack=dict(PACK), bonus=BONUS)


def _stream(seed, label):
    i = 0
    while True:
        for byte in sha256(f'{seed}:{label}:{i}'.encode()).digest():
            yield byte
        i += 1


def _u16(rng):
    return next(rng) * 256 + next(rng)


# ------------------------------------------------------------------------------------------------ weave
def turn(mask, times=1):
    """A quarter turn clockwise: N -> E -> S -> W -> N."""
    for _ in range(times % 4):
        mask = ((mask << 1) | (mask >> 3)) & 15
    return mask


def taps_to(shown, solved):
    return next(t for t in range(4) if turn(shown, t) == solved)


def matched(masks, w, h):
    """Ends that meet the end of their neighbour."""
    count = 0
    for cell, mask in enumerate(masks):
        x, y = cell % w, cell // w
        for bit, dx, dy, back in DIRS:
            nx, ny = x + dx, y + dy
            if mask & bit and 0 <= nx < w and 0 <= ny < h and masks[ny * w + nx] & back:
                count += 1
    return count


def ends(masks):
    return sum(bin(m).count('1') for m in masks)


def _weave_tree(rng, w, h):
    """A random spanning tree of the grid (randomized Prim) with no node of degree 4; None when a try gets stuck."""
    size = w * h
    masks, inside = [0] * size, {next(rng) % size}
    while len(inside) < size:
        edges = []
        for cell in sorted(inside):
            if bin(masks[cell]).count('1') >= 3:
                continue
            x, y = cell % w, cell // w
            for bit, dx, dy, back in DIRS:
                nx, ny = x + dx, y + dy
                if 0 <= nx < w and 0 <= ny < h and ny * w + nx not in inside:
                    edges.append((cell, bit, ny * w + nx, back))
        if not edges:
            return None
        cell, bit, other, back = edges[_u16(rng) % len(edges)]
        masks[cell] |= bit
        masks[other] |= back
        inside.add(other)
    return masks


def weave_solution(seed):
    """(plan, the planned solution); the solution never leaves the server (tests play it)."""
    rng, w, h = _stream(seed, 'weave'), WEAVE['w'], WEAVE['h']
    while True:
        solution = _weave_tree(rng, w, h)
        if solution is None:
            continue
        tiles = [turn(m, next(rng) % 4) for m in solution]
        par = sum(taps_to(t, m) for t, m in zip(tiles, solution))
        if par >= WEAVE['min_par'] and matched(tiles, w, h) < ends(tiles):
            return dict(v=WEAVE['v'], w=w, h=h, tiles=tiles, par=par), solution


def make_weave_plan(seed):
    return weave_solution(seed)[0]


def weave_result(plan, log):
    """Server replay -> {score, end, taps, woven, matched, total} or None when the log breaks the rules."""
    if not (isinstance(log, dict) and set(log) == {'v', 'taps'} and type(log['v']) is int and log['v'] == WEAVE['v']):
        return None
    taps = log['taps']
    if not (isinstance(taps, list) and len(taps) <= WEAVE['max_taps']):
        return None
    w, h = plan['w'], plan['h']
    masks, total = list(plan['tiles']), ends(plan['tiles'])
    start = matched(masks, w, h)
    prev, used, end, woven = -WEAVE['tap_gap'], 0, 0, False
    for tap in taps:
        if not (isinstance(tap, list) and len(tap) == 2 and all(type(v) is int for v in tap)):
            return None
        ms, cell = tap
        if not (prev + WEAVE['tap_gap'] <= ms <= WEAVE['limit_ms'] and 0 <= cell < w * h):
            return None
        prev = ms
        if woven:
            continue                                     # a tap after the basket is woven changes nothing
        masks[cell] = turn(masks[cell])
        used, end = used + 1, ms
        woven = matched(masks, w, h) == total
    now = matched(masks, w, h)
    if woven:
        score = max(WEAVE['solved_floor'], 1000 - WEAVE['extra_pen'] * max(0, used - plan['par']))
    else:
        score = WEAVE['partial_max'] * max(0, now - start) // max(1, total - start)
    return dict(score=score, end=end, taps=used, woven=woven, matched=now, total=total)


# ------------------------------------------------------------------------------------------------ root
def _too_close(beads, x, y, parent, gap):
    """Is a new bead off ``parent`` too close to the root elsewhere?  The parent's own neighbours are its fork, not a crossing."""
    family = {parent, beads[parent]['p']} | {i for i, b in enumerate(beads) if b['p'] == parent}
    return any(i not in family and (b['x'] - x) ** 2 + (b['y'] - y) ** 2 < gap * gap for i, b in enumerate(beads))


def _grow(rng, beads, parent, angle, count, bend, gap):
    """Grow a root from ``parent``: ``angle`` in degrees from straight down (+ to the right), bending toward down by ``bend``."""
    step, made = ROOT['step'], []
    for _ in range(count):
        angle += next(rng) % 21 - 10
        angle -= bend if angle > 0 else -bend if angle < 0 else 0
        p = beads[parent]
        x = round(p['x'] + step * math.sin(math.radians(angle)))
        y = round(p['y'] + step * math.cos(math.radians(angle)))
        if not (60 <= x <= ROOT['w'] - 60 and y <= ROOT['h'] - 70) or _too_close(beads, x, y, parent, gap):
            break
        beads.append(dict(x=x, y=y, p=parent))
        parent = len(beads) - 1
        made.append(parent)
    return made


def make_root_plan(seed):
    rng = _stream(seed, 'root')
    while True:
        beads = [dict(x=440 + next(rng) % 121, y=150, p=-1)]
        main = _grow(rng, beads, 0, next(rng) % 31 - 15, 24, 3, 70)
        if len(main) < 20:
            continue
        side = 1 if next(rng) % 2 else -1
        branches = []
        for lo in (3, 9, 15):
            at = main[lo + next(rng) % 4]
            made = _grow(rng, beads, at, side * (55 + next(rng) % 16), 7 + next(rng) % 3, 4, 70)
            side = -side
            if len(made) >= 3:
                branches.append(made)
        if len(branches) < 2:
            continue
        longest = max(branches, key=len)
        _grow(rng, beads, longest[2], (1 if beads[longest[2]]['x'] < beads[longest[1]]['x'] else -1) * 40, 4 + next(rng) % 3, 3, 70)
        picks = (main[4 + next(rng) % 6], main[13 + next(rng) % 6], branches[next(rng) % len(branches)][2])
        hard = [dict(x=beads[i]['x'], y=beads[i]['y'], r=80 + next(rng) % 51) for i in picks]
        return dict(v=ROOT['v'], w=ROOT['w'], h=ROOT['h'], beads=beads, hard=hard)


def _torn(beads, top):
    """A tear loses ``tear_loss`` beads down the chain from ``top`` (it stops after a fork); the root past them can still be led."""
    out, k = [], top
    while k is not None and len(out) < ROOT['tear_loss']:
        out.append(k)
        kids = [i for i, b in enumerate(beads) if b['p'] == k]
        k = kids[0] if len(kids) == 1 else None
    return set(out)


def _open(beads, st):
    """Beads the finger may collect: not taken, not lost, and the nearest ancestor that was not lost is collected."""
    def led(k):
        while k in st['lost']:
            k = beads[k]['p']
        return k in st['got']
    return [k for k, b in enumerate(beads) if k not in st['got'] and k not in st['lost'] and led(b['p'])]


def _in_hard(plan, x, y):
    return any((z['x'] - x) ** 2 + (z['y'] - y) ** 2 <= z['r'] ** 2 for z in plan['hard'])


def root_step(plan, st, stroke, i):
    """Apply point ``i`` of a stroke to the state; returns 'tear', 'stray' or ''.  The client runs the same step live."""
    beads, reach2, stray2 = plan['beads'], ROOT['reach'] ** 2, ROOT['stray'] ** 2
    t, x, y = stroke[i]
    j = i
    while j > 0 and t - stroke[j][0] < ROOT['window_ms']:
        j -= 1
    dt = max(t - stroke[j][0], ROOT['window_ms'])
    d2 = (x - stroke[j][1]) ** 2 + (y - stroke[j][2]) ** 2
    limit = ROOT['hard'] if _in_hard(plan, x, y) else ROOT['soft']
    open_ = _open(beads, st)
    if d2 * 1_000_000 > limit * limit * dt * dt:
        near = min(open_, key=lambda k: ((beads[k]['x'] - x) ** 2 + (beads[k]['y'] - y) ** 2, k), default=None)
        if near is not None and (beads[near]['x'] - x) ** 2 + (beads[near]['y'] - y) ** 2 <= stray2:
            st['lost'] |= _torn(beads, near)
            st['torn'].append(near)
        return 'tear'
    grew = True
    while grew:
        grew = False
        for k in open_:
            if k not in st['got'] and (beads[k]['x'] - x) ** 2 + (beads[k]['y'] - y) ** 2 <= reach2:
                st['got'].add(k)
                grew = True
        open_ = _open(beads, st)
    live = [k for k in range(len(beads)) if k not in st['lost']]
    if all((beads[k]['x'] - x) ** 2 + (beads[k]['y'] - y) ** 2 > stray2 for k in live):
        return 'stray'
    return ''


def root_starts(plan, st, x, y):
    reach2 = ROOT['reach'] ** 2
    return any((plan['beads'][k]['x'] - x) ** 2 + (plan['beads'][k]['y'] - y) ** 2 <= reach2 for k in st['got'])


def root_result(plan, log):
    """Server replay -> {score, end, got, lost, total, torn} or None when the log breaks the rules."""
    if not (isinstance(log, dict) and set(log) == {'v', 'strokes'} and type(log['v']) is int and log['v'] == ROOT['v']):
        return None
    strokes = log['strokes']
    if not (isinstance(strokes, list) and len(strokes) <= ROOT['max_strokes']):
        return None
    m, points, prev = ROOT['margin'], 0, -ROOT['sample_gap']
    for stroke in strokes:
        if not (isinstance(stroke, list) and stroke):
            return None
        for pt in stroke:
            if not (isinstance(pt, list) and len(pt) == 3 and all(type(v) is int for v in pt)):
                return None
            t, x, y = pt
            if not (prev + ROOT['sample_gap'] <= t <= ROOT['limit_ms'] and -m <= x <= plan['w'] + m and -m <= y <= plan['h'] + m):
                return None
            prev = t
        points += len(stroke)
    if points > ROOT['max_points']:
        return None
    st = dict(got={0}, lost=set(), torn=[])
    for stroke in strokes:
        if not root_starts(plan, st, stroke[0][1], stroke[0][2]):
            continue
        for i in range(len(stroke)):
            if root_step(plan, st, stroke, i):
                break
    total = len(plan['beads']) - 1
    return dict(score=(len(st['got']) - 1) * 1000 // total, end=prev if strokes else 0, got=len(st['got']) - 1,
                lost=len(st['lost']), total=total, torn=st['torn'])


# ------------------------------------------------------------------------------------------------ PACK «Вьюк на двоих»
_WEIGHT = {k: w for k, w, _ in PACK_KINDS}
_FRAGILE = {k for k, _, f in PACK_KINDS if f}
PACK_NAMES = dict(saffron='Мешочек шафрана', dishes='Короб с посудой', silk='Тюк шёлка', carpet='Скатка ковра',
                  spice='Ящик пряностей', oil='Кувшин масла', pot='Медный котёл')


def make_pack_plan(seed):
    """Six equal pairs and two spares, shuffled: the pile both neighbours see."""
    rng, n = _stream(seed, 'pack'), len(PACK_KINDS)
    pairs = [PACK['kinds'][next(rng) % n] for _ in range(PACK['pairs'])]
    pile = [k for k in pairs for _ in range(2)] + [PACK['kinds'][next(rng) % n] for _ in range(PACK['spares'])]
    for i in range(len(pile) - 1, 0, -1):                         # Fisher-Yates on 16-bit draws
        j = (next(rng) * 256 + next(rng)) % (i + 1)
        pile[i], pile[j] = pile[j], pile[i]
    return dict(v=PACK['v'], pile=pile)


def pack_state(plan, moves):
    """Replay the moves: {taken, load[side][col] = kinds bottom up}; None for a bad move or too many moves."""
    if not isinstance(moves, list) or len(moves) > PACK_MOVES:
        return None
    taken, load = set(), [[[] for _ in range(PACK['cols'])] for _ in range(2)]
    for i, m in enumerate(moves):
        if not (isinstance(m, list) and len(m) == 2 and all(type(v) is int for v in m)):
            return None
        b, col = m
        if not (0 <= b < len(plan['pile']) and b not in taken and 0 <= col < PACK['cols']):
            return None
        stack = load[i % 2][col]
        if len(stack) >= PACK['tiers']:
            return None
        taken.add(b)
        stack.append(plan['pile'][b])
    return dict(taken=taken, load=load)


def pack_tilt(load):
    """Left minus right of weight x arm (1 at the camel's side, 2 outer): > 0 leans left."""
    return sum((1 if side == 0 else -1) * _WEIGHT[k] * (col + 1)
               for side in range(2) for col in range(PACK['cols']) for k in load[side][col])


def pack_score(load):
    tilt = pack_tilt(load)
    inv = cracked = 0
    for side in load:
        for stack in side:
            for lower, upper in zip(stack, stack[1:]):
                inv += _WEIGHT[upper] > _WEIGHT[lower]
                cracked += lower in _FRAGILE and _WEIGHT[upper] > _WEIGHT[lower]
    even = PACK['even'] * max(0, PACK['tilt_span'] - abs(tilt)) // PACK['tilt_span']
    low = max(0, PACK['low'] - PACK['low_pen'] * inv)
    safe = max(0, PACK['safe'] - PACK['crack_pen'] * cracked)
    return dict(score=even + low + safe, tilt=tilt, inv=inv, cracked=cracked, even=even, low=low, safe=safe)


def master_move(plan, moves):
    """The caravan master's move for whoever's turn it is: the least tilt after it, then the heaviest bundle, then the lower
    nest, then the column at the camel's side, then the first bundle in the pile."""
    st = pack_state(plan, moves)
    side, best = len(moves) % 2, None
    for b, kind in enumerate(plan['pile']):
        if b in st['taken']:
            continue
        for col in range(PACK['cols']):
            height = len(st['load'][side][col])
            if height >= PACK['tiers']:
                continue
            arm = (col + 1) * _WEIGHT[kind] * (1 if side == 0 else -1)
            key = (abs(pack_tilt(st['load']) + arm), -_WEIGHT[kind], height, col, b)
            if best is None or key < best[0]:
                best = (key, [b, col])
    return best[1]


def pack_finish(plan, moves):
    """All twelve moves (the master's after the players') and the result: the load's points times the share of the
    players' moves."""
    full = [list(m) for m in moves]
    while len(full) < PACK_MOVES:
        full.append(master_move(plan, full))
    res = pack_score(pack_state(plan, full)['load'])
    played = len(moves)                    # the master's moves earn nothing: nobody playing is the autopilot, x1.0
    res.update(moves=full, master=PACK_MOVES - played, load_score=res['score'], score=res['score'] * played // PACK_MOVES)
    return res


def make_pack_game(seed, expires_at, side, q_auto):
    return dict(kind='pack', state='open', seed=seed, expires_at=expires_at, q=q_auto, score=0, plan=make_pack_plan(seed),
                moves=[], side=side)


def pack_valid(game):
    plan = game.get('plan')
    return (game.get('side') in (0, 1) and isinstance(plan, dict) and isinstance(plan.get('pile'), list)
            and len(plan['pile']) == 2 * PACK['pairs'] + PACK['spares'] and all(k in _WEIGHT for k in plan['pile'])
            and pack_state(plan, game.get('moves')) is not None)


# ------------------------------------------------------------------------------------------------ split
def _split_leaves(rng):
    """One try of the guillotine cutter: (cuts, leaves) of the whole slab."""
    S = SPLIT
    cuts, leaves = [], []

    def go(x, y, w, h, depth):
        if w * h == 1 or (max(w, h) <= S['max_dim'] and S['block_min'] <= w * h <= S['block_max'] and (depth >= 2 or _u16(rng) % 3 == 0)):
            leaves.append((x, y, w, h))
            return
        opts = [(0, c) for c in range(1, w)] + [(1, c) for c in range(1, h)]
        axis, c = opts[_u16(rng) % len(opts)]
        if axis == 0:
            cuts.append([0, x + c, y, y + h])
            go(x, y, c, h, depth + 1)
            go(x + c, y, w - c, h, depth + 1)
        else:
            cuts.append([1, y + c, x, x + w])
            go(x, y, w, c, depth + 1)
            go(x, y + c, w, h - c, depth + 1)

    go(0, 0, S['w'], S['h'], 0)
    return cuts, leaves


def make_split_plan(seed):
    return split_solution(seed)[0]


def split_solution(seed):
    """(plan, cuts): slab, veins (the generator's cuts and one false vein across a block), flaws in the waste, the order and the
    wedges; ``cuts`` are the generator's cuts ``[axis, line, t]`` in an order that can be played (each crosses a piece then)."""
    S, rng = SPLIT, _stream(seed, 'split')
    while True:
        cuts, leaves = _split_leaves(rng)
        waste = [l for l in leaves if l[2] * l[3] < S['block_min']]
        blocks = [l for l in leaves if l[2] * l[3] >= S['block_min']]
        if not (S['leaves_min'] <= len(leaves) <= S['leaves_max'] and 1 <= len(waste) <= S['waste_max']
                and len(blocks) >= S['blocks_min'] and len({(min(w, h), max(w, h)) for _, _, w, h in blocks}) >= 3):
            continue
        flaws = []
        for x, y, w, h in waste:
            k = _u16(rng) % (w * h)
            flaws.append([x + k % w, y + k // w])
        wide = [b for b in blocks if b[2] >= 2 and b[3] >= 2]
        x, y, w, h = wide[_u16(rng) % len(wide)]
        false = [0, x + w // 2, y, y + h] if _u16(rng) % 2 else [1, y + h // 2, x, x + w]
        order = sorted((sorted((w, h)) for _, _, w, h in blocks), key=lambda o: (-o[0] * o[1], o))
        plan = dict(v=S['v'], w=S['w'], h=S['h'], veins=sorted(cuts + [false]), flaws=sorted(flaws), order=order,
                    wedges=len(cuts) + 1)
        return plan, [[a, line, lo] for a, line, lo, _ in cuts]


def _vein_units(plan):
    return {(a, line, t) for a, line, lo, hi in plan['veins'] for t in range(lo, hi)}


def split_cut(plan, pieces, cut, units=None):
    """Apply ``[axis, line, t]`` to ``pieces`` (list of [x, y, w, h]) in place -> its wedge cost, or None when no piece is crossed."""
    axis, line, t = cut
    for i, (x, y, w, h) in enumerate(pieces):
        if axis == 0 and x < line < x + w and y <= t < y + h:
            pieces[i:i + 1] = [[x, y, line - x, h], [line, y, x + w - line, h]]
            span = range(y, y + h)
        elif axis == 1 and y < line < y + h and x <= t < x + w:
            pieces[i:i + 1] = [[x, y, w, line - y], [x, line, w, y + h - line]]
            span = range(x, x + w)
        else:
            continue
        units = _vein_units(plan) if units is None else units
        return SPLIT['vein_cost'] if all((axis, line, k) in units for k in span) else SPLIT['plain_cost']
    return None


def split_score(plan, pieces):
    """-> (score, matched blocks, a flag per piece: 1 block, 0 crumb) with the order matched by size, rotation allowed."""
    left = [tuple(o) for o in plan['order']]
    flaws = [tuple(f) for f in plan['flaws']]
    area, flags = 0, []
    for x, y, w, h in pieces:
        size = tuple(sorted((w, h)))
        ok = size in left and not any(x <= fx < x + w and y <= fy < y + h for fx, fy in flaws)
        if ok:
            left.remove(size)
            area += w * h
        flags.append(1 if ok else 0)
    total = sum(a * b for a, b in plan['order'])
    return 1000 * area // total, sum(flags), flags


def split_result(plan, log):
    """Server replay -> {score, end, cuts, wedges, blocks, pieces, flags} or None when the log breaks the rules."""
    S = SPLIT
    if not (isinstance(log, dict) and set(log) == {'v', 'cuts'} and type(log['v']) is int and log['v'] == S['v']):
        return None
    cuts = log['cuts']
    if not (isinstance(cuts, list) and len(cuts) <= S['max_cuts']):
        return None
    pieces, units, prev, spent, end = [[0, 0, plan['w'], plan['h']]], _vein_units(plan), -S['cut_gap'], 0, 0
    for cut in cuts:
        if not (isinstance(cut, list) and len(cut) == 4 and all(type(v) is int for v in cut)):
            return None
        ms, axis, line, t = cut
        if not (prev + S['cut_gap'] <= ms <= S['limit_ms'] and axis in (0, 1)):
            return None
        cost = split_cut(plan, pieces, [axis, line, t], units)
        if cost is None or spent + cost > plan['wedges']:
            return None
        prev, spent, end = ms, spent + cost, ms
    score, blocks, flags = split_score(plan, pieces)
    return dict(score=score, end=end, cuts=len(cuts), wedges=spent, blocks=blocks, pieces=pieces, flags=flags)


# ------------------------------------------------------------------------------------------------ shoal
def shoal_at(run, t):
    """Where the shoal of ``run`` is ``t`` ms after the run started (it keeps swimming past the edge)."""
    turn = run['turn']
    if not turn or t <= turn:
        return run['x0'] + run['vx'] * t // 1000, run['y0'] + run['vy'] * t // 1000
    tx, ty = run['x0'] + run['vx'] * turn // 1000, run['y0'] + run['vy'] * turn // 1000
    return tx + run['vx2'] * (t - turn) // 1000, ty + run['vy2'] * (t - turn) // 1000


def _inside(x, y):
    return 0 <= x <= SHOAL['size'] and 0 <= y <= SHOAL['size']


def make_shoal_plan(seed):
    """Five runs; ``end`` is the last ``step_ms`` the shoal is still in the sea, at most ``run_max``."""
    S, rng = SHOAL, _stream(seed, 'shoal')
    runs = []
    while len(runs) < S['runs']:
        side = _u16(rng) % 2
        speed = S['speed_min'] + _u16(rng) % (S['speed_max'] - S['speed_min'] + 1)
        a = _u16(rng) % (2 * S['angle_max'] + 1) - S['angle_max']
        y0 = S['y_min'] + _u16(rng) % (S['y_max'] - S['y_min'] + 1)
        dx = -1 if side else 1
        run = dict(x0=S['size'] - S['x_in'] if side else S['x_in'], y0=y0, vx=dx * round(speed * math.cos(math.radians(a))),
                   vy=round(speed * math.sin(math.radians(a))), turn=0, vx2=0, vy2=0, w=1 + _u16(rng) % 3)
        if _u16(rng) % 2:
            bend = (S['bend_min'] + _u16(rng) % (S['bend_max'] - S['bend_min'] + 1)) * (1 if _u16(rng) % 2 else -1)
            a2 = max(-75, min(75, a + bend))
            run.update(turn=S['turn_min'] + _u16(rng) % (S['turn_max'] - S['turn_min'] + 1),
                       vx2=dx * round(speed * math.cos(math.radians(a2))), vy2=round(speed * math.sin(math.radians(a2))))
            tx, ty = shoal_at(run, run['turn'])
            if not (100 <= tx <= 900 and 100 <= ty <= 900):
                continue
        end = 0
        while end + S['step_ms'] <= S['run_max'] and _inside(*shoal_at(run, end + S['step_ms'])):
            end += S['step_ms']
        if end < S['stay_ms']:
            continue
        run['end'] = end
        runs.append(run)
    return dict(v=S['v'], size=S['size'], runs=runs)


def shoal_catch(run, t, x, y):
    """Catch (permille) of a net landing at (x, y) ``t`` ms into the run."""
    S = SHOAL
    sx, sy = shoal_at(run, t)
    d = math.isqrt((sx - x) ** 2 + (sy - y) ** 2)
    return 1000 if d <= S['full'] else 0 if d >= S['zero'] else 1000 * (S['zero'] - d) // (S['zero'] - S['full'])


def shoal_result(plan, log):
    """Server replay -> {score, end, throws, caught, catches, starts} or None when the log breaks the rules."""
    S = SHOAL
    if not (isinstance(log, dict) and set(log) == {'v', 'throws'} and type(log['v']) is int and log['v'] == S['v']):
        return None
    throws, runs = log['throws'], plan['runs']
    if not (isinstance(throws, list) and len(throws) <= len(runs)):
        return None
    catches, starts, k, start, end = [0] * len(runs), [], 0, 0, 0
    for th in throws:
        if not (isinstance(th, list) and len(th) == 3 and all(type(v) is int for v in th)):
            return None
        ms, x, y = th
        if not (0 <= x <= S['size'] and 0 <= y <= S['size'] and ms <= S['limit_ms']):
            return None
        while k < len(runs) and ms > start + runs[k]['end']:          # runs nobody threw at
            starts.append(start)
            start, k = start + runs[k]['end'] + S['haul_ms'], k + 1
        if k >= len(runs) or ms < start + S['first_ms']:
            return None
        starts.append(start)
        catches[k] = shoal_catch(runs[k], ms - start + S['flight_ms'], x, y)
        end = ms + S['flight_ms']
        start, k = end + S['haul_ms'], k + 1
    weight = sum(r['w'] for r in runs)
    score = sum(r['w'] * c for r, c in zip(runs, catches)) // weight
    return dict(score=score, end=end, throws=len(throws), caught=sum(1 for c in catches if c), catches=catches, starts=starts)


# ------------------------------------------------------------------------------------------------ herd
def make_herd_plan(seed):
    """Gates (the next at least ``shift`` from the last), the yaks at the top, a wander vector (x64) per yak and second,
    the stubborn spans of every yak."""
    H, rng = HERD, _stream(seed, 'herd')
    gaps = []
    while len(gaps) < len(H['fences']):
        x = H['gap_min'] + _u16(rng) % (H['gap_max'] - H['gap_min'] + 1)
        if not gaps or abs(x - gaps[-1]) >= H['shift']:
            gaps.append(x)
    yaks, (lo, hi) = [], H['start_y']
    while len(yaks) < H['yaks']:
        x, y = 250 + _u16(rng) % 501, lo + _u16(rng) % (hi - lo + 1)
        if all((x - a) ** 2 + (y - b) ** 2 >= (2 * H['yak_r'] + 6) ** 2 for a, b in yaks):
            yaks.append([x, y])
    wander = []
    for _ in range(H['yaks']):
        row = []
        for _ in range(H['limit_ms'] // H['wander_ms'] + 1):
            a = math.radians(_u16(rng) % 360)
            row.append([round(64 * math.cos(a)), round(64 * math.sin(a))])
        wander.append(row)
    stubborn = []
    for _ in range(H['yaks']):
        spans = []
        for _ in range(H['stubborn'][0] + _u16(rng) % (H['stubborn'][1] - H['stubborn'][0] + 1)):
            a = 2000 + _u16(rng) % (H['limit_ms'] - 6000)
            spans.append([a, a + H['stubborn_ms'][0] + _u16(rng) % (H['stubborn_ms'][1] - H['stubborn_ms'][0] + 1)])
        stubborn.append(sorted(spans))
    return dict(v=H['v'], size=H['size'], gaps=gaps, yaks=yaks, wander=wander, stubborn=stubborn)


def herd_start(plan):
    F = HERD['fx']
    return dict(t=0, p=[[x * F, y * F] for x, y in plan['yaks']], v=[[0, 0] for _ in plan['yaks']], pen=[False] * len(plan['yaks']),
                dog=[HERD['dog0'][0] * F, HERD['dog0'][1] * F], target=None, whistle=None)


def herd_stage(st, i):
    """Walls behind yak ``i`` (the pen counts as the last)."""
    H = HERD
    if st['pen'][i]:
        return len(H['fences'])
    return sum(1 for fy in H['fences'][:-1] if st['p'][i][1] > fy * H['fx'])


def herd_score(st):
    n = len(st['p']) * len(HERD['fences'])
    return 1000 * sum(herd_stage(st, i) for i in range(len(st['p']))) // n


def herd_stubborn(plan, i, t):
    return any(a <= t < b for a, b in plan['stubborn'][i])


def herd_step(plan, st):
    """One step of ``step_ms``: the dog runs to the target, every free yak moves."""
    H, F = HERD, HERD['fx']
    if st['target']:
        tx, ty = st['target'][0] * F, st['target'][1] * F
        dx, dy = tx - st['dog'][0], ty - st['dog'][1]
        d, m = math.isqrt(dx * dx + dy * dy), H['dog_max'] * F
        st['dog'] = [tx, ty] if d <= m else [st['dog'][0] + dx * m // d, st['dog'][1] + dy * m // d]
    t, free = st['t'], [i for i, pen in enumerate(st['pen']) if not pen]
    if free:
        p, v = st['p'], st['v']
        cx, cy = sum(p[i][0] for i in free) // len(free), sum(p[i][1] for i in free) // len(free)
        whistling = st['whistle'] is not None and t - st['whistle'] < H['whistle_ms']
        R, S2, far, wk = H['fear'] * F, 2 * H['yak_r'] * F, H['coh_far'] * F, t // H['wander_ms']
        last = len(H['fences']) - 1
        for i in free:
            px, py = p[i]
            ax, ay = 0, H['downhill']
            dx, dy = px - st['dog'][0], py - st['dog'][1]
            d = math.isqrt(dx * dx + dy * dy)
            near = d < R
            if near and d > 0:
                f = (R - d) * H['flee'] // R // (3 if herd_stubborn(plan, i, t) else 1)
                ax += dx * f // d
                ay += dy * f // d
            gx, gy = cx - px, cy - py
            dc = math.isqrt(gx * gx + gy * gy)
            if (dc > far or whistling) and dc > 0:
                k = H['whistle_coh'] if whistling else H['coh']
                ax += gx * k // dc
                ay += gy * k // dc
            for j in free:
                if j == i:
                    continue
                sx, sy = px - p[j][0], py - p[j][1]
                s = math.isqrt(sx * sx + sy * sy)
                if s < S2:
                    if s == 0:
                        sx, sy, s = (1 if i > j else -1), 0, 1
                    f = (S2 - s) * H['sep'] // S2
                    ax += sx * f // s
                    ay += sy * f // s
            if not near and not whistling:
                w = plan['wander'][i][wk]
                ax += w[0] * H['wander'] // 64
                ay += w[1] * H['wander'] // 64
            vx = (v[i][0] + ax) * H['damp'][0] // H['damp'][1]
            vy = (v[i][1] + ay) * H['damp'][0] // H['damp'][1]
            sp, m = math.isqrt(vx * vx + vy * vy), H['yak_max'] * F
            if sp > m:
                vx, vy = vx * m // sp, vy * m // sp
            lo, hi = H['yak_r'] * F, (H['size'] - H['yak_r']) * F
            nx, ny = max(lo, min(hi, px + vx)), max(lo, min(hi, py + vy))
            for k, fy in enumerate(H['fences']):
                Y, pad = fy * F, H['fence_pad'] * F
                gl = (plan['gaps'][k] - H['gap'] // 2 + H['yak_r']) * F
                gr = (plan['gaps'][k] + H['gap'] // 2 - H['yak_r']) * F
                inside = gl <= nx <= gr
                if py <= Y < ny and not inside:
                    ny, vy = min(ny, Y - pad), 0
                elif py >= Y > ny and not inside:
                    ny, vy = max(ny, Y + pad), 0
                elif not inside and abs(ny - Y) < pad:
                    ny = Y - pad if py < Y else Y + pad
                if k == last and py <= Y < ny and inside:
                    st['pen'][i] = True
            p[i], v[i] = [nx, ny], [vx, vy]
    st['t'] = t + H['step_ms']


def herd_whistle_ok(st):
    return st['whistle'] is None or st['t'] - st['whistle'] >= HERD['whistle_gap']


def herd_result(plan, log):
    """Server replay -> {score, end, penned, moves, whistles} or None when the log breaks the rules."""
    H = HERD
    if not (isinstance(log, dict) and set(log) == {'v', 'moves', 'whistles', 'end'} and type(log['v']) is int and log['v'] == H['v']):
        return None
    moves, whistles, end = log['moves'], log['whistles'], log['end']
    if not (isinstance(moves, list) and isinstance(whistles, list) and type(end) is int and 0 <= end <= H['limit_ms']
            and end % H['step_ms'] == 0):
        return None
    prev = -1
    for mv in moves:
        if not (isinstance(mv, list) and len(mv) == 3 and all(type(x) is int for x in mv)):
            return None
        ms, x, y = mv
        if not (prev < ms <= end and ms % H['step_ms'] == 0 and 0 <= x <= H['size'] and 0 <= y <= H['size']):
            return None
        prev = ms
    prev = None
    for ms in whistles:
        if not (type(ms) is int and 0 <= ms <= end and ms % H['step_ms'] == 0 and (prev is None or ms - prev >= H['whistle_gap'])):
            return None
        prev = ms
    st, mi, wi = herd_start(plan), 0, 0
    while st['t'] < end and not all(st['pen']):
        if mi < len(moves) and moves[mi][0] == st['t']:
            st['target'] = moves[mi][1:]
            mi += 1
        if wi < len(whistles) and whistles[wi] == st['t']:
            st['whistle'] = st['t']
            wi += 1
        herd_step(plan, st)
    if mi < len(moves) or wi < len(whistles):          # input after the herd was in: the client stops there too
        return None
    return dict(score=herd_score(st), end=st['t'], penned=sum(st['pen']), moves=len(moves), whistles=len(whistles))


# ------------------------------------------------------------------------------------------------ cones
def _pick(rng, lo, hi, step=1):
    return lo + _u16(rng) % ((hi - lo) // step + 1) * step


def make_cones_plan(seed):
    """The sway (extremes on alternate sides, ``half`` apart, each with its amplitude) and, for every possible hit, three cones
    (one per tier of the crown: [jitter x, y0, vx, vy], a quarter fly back slower) and maybe a dry branch."""
    C, rng = CONES, _stream(seed, 'cones')
    side, ext, t = (1 if next(rng) % 2 else -1), [], C['ext0']
    while t <= C['limit_ms'] + C['half'][1]:
        ext.append([t, side, _pick(rng, *C['amp'])])
        side, t = -side, t + _pick(rng, *C['half'], C['step_ms'])
    hits = []
    for _ in range(C['hits_max']):
        cones = []
        for tier in range(3):
            back = _pick(rng, 0, 99) < C['back']
            jx, y0, vx, vy = _pick(rng, -C['jit'], C['jit']), _pick(rng, *C['y0'][tier]), _pick(rng, *C['vx']), _pick(rng, *C['vy'][tier])
            cones.append([jx, y0, -(vx // 3) if back else vx, vy])
        branch = None
        if _pick(rng, 0, 99) < C['branch']:
            branch = [_pick(rng, -C['jit'], C['jit']), _pick(rng, *C['y0'][0]), _pick(rng, *C['branch_vx']), C['branch_vy']]
        hits.append(dict(cones=cones, branch=branch))
    return dict(v=C['v'], w=C['w'], h=C['h'], ext=ext, hits=hits)


def cones_start(plan):
    return dict(t=0, box=CONES['box0'] * CONES['fx'], target=CONES['box0'], left=CONES['crown'], air=[], ground=[], caught=0,
                branches=0, last_hit=None, hits=0, perfect=0)


def cones_beat(plan, t):
    """The extreme nearest to ``t`` (the first of two equally near) and the hit's grade: 0 in time, 1 near, 2 off."""
    best = min(plan['ext'], key=lambda e: abs(e[0] - t))
    d = abs(best[0] - t)
    return best, (0 if d <= CONES['perfect'] else 1 if d <= CONES['good'] else 2)


def cones_ready(st):
    return st['last_hit'] is None or st['t'] - st['last_hit'] >= CONES['cool_ms']


def cones_hit(plan, st):
    """Strike at the current step; returns [grade, cones knocked]."""
    C, F = CONES, CONES['fx']
    (_, side, amp), grade = cones_beat(plan, st['t'])
    n = min(C['give'][grade], st['left'])
    h = plan['hits'][st['hits']]
    st['hits'] += 1
    st['last_hit'] = st['t']
    st['perfect'] += grade == 0
    x0 = (500 + side * amp) * F
    for jx, y0, vx, vy in h['cones'][:n]:
        st['air'].append([x0 + jx * F, y0 * F, vx * side, vy, 0])
    st['left'] -= n
    if n and h['branch']:
        jx, y0, vx, vy = h['branch']
        st['air'].append([x0 + jx * F, y0 * F, vx * side, vy, 1])
    return [grade, n]


def cones_step(plan, st):
    C, F = CONES, CONES['fx']
    d, m = st['target'] * F - st['box'], C['box_speed'] * F
    st['box'] += max(-m, min(m, d))
    keep, rim, ground = [], C['rim'] * F, C['ground'] * F
    for thing in st['air']:
        x, y, vx, vy, br = thing
        vy += C['g']
        x, ny = x + vx, y + vy
        if y < rim <= ny and abs(x - st['box']) <= C['half_w'] * F:
            if br:
                st['branches'] += 1
                st['caught'] = max(0, st['caught'] - 1)
            else:
                st['caught'] += 1
            continue
        if ny >= ground:
            st['ground'].append([x // F, br])
            continue
        keep.append([x, ny, vx, vy, br])
    st['air'] = keep
    st['t'] += C['step_ms']


def cones_over(st):
    return st['t'] >= CONES['limit_ms'] or (st['left'] == 0 and not st['air'])


def cones_result(plan, log):
    """Server replay -> {score, end, caught, hits, perfect, branches} or None when the log breaks the rules."""
    C = CONES
    if not (isinstance(log, dict) and set(log) == {'v', 'hits', 'moves', 'end'} and type(log['v']) is int and log['v'] == C['v']):
        return None
    hits, moves, end = log['hits'], log['moves'], log['end']
    if not (isinstance(hits, list) and isinstance(moves, list) and type(end) is int and 0 <= end <= C['limit_ms']
            and end % C['step_ms'] == 0 and len(hits) <= C['hits_max']):
        return None
    prev = None
    for ms in hits:
        if not (type(ms) is int and 0 <= ms < end and ms % C['step_ms'] == 0 and (prev is None or ms - prev >= C['cool_ms'])):
            return None
        prev = ms
    prev = -1
    for mv in moves:
        if not (isinstance(mv, list) and len(mv) == 2 and all(type(x) is int for x in mv)):
            return None
        ms, x = mv
        if not (prev < ms < end and ms % C['step_ms'] == 0 and C['box_x'][0] <= x <= C['box_x'][1]):
            return None
        prev = ms
    st, hi, mi = cones_start(plan), 0, 0
    while st['t'] < end and not cones_over(st):
        if mi < len(moves) and moves[mi][0] == st['t']:
            st['target'] = moves[mi][1]
            mi += 1
        if hi < len(hits) and hits[hi] == st['t']:
            cones_hit(plan, st)
            hi += 1
        cones_step(plan, st)
    if hi < len(hits) or mi < len(moves):              # input after the cedar was bare: the client stops there too
        return None
    return dict(score=1000 * st['caught'] // C['crown'], end=st['t'], caught=st['caught'], hits=len(hits), perfect=st['perfect'],
                branches=st['branches'])


# ------------------------------------------------------------------------------------------------ stars
def _star_copy(points, deg, scale, mirror, cx, cy):
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    out = []
    for x, y, m in points:
        x, y = (-x if mirror else x) * scale / 100, y * scale / 100
        out.append([round(cx + x * c - y * s), round(cy + x * s + y * c), m])
    return out


def _star_likeness(a, b):
    """How far two copies are from looking alike: the least, over turns about their centres, of the worst distance from a star
    of one to the nearest star of the other (so a symmetric figure is caught whatever its numbering)."""
    def centred(p):
        mx, my = sum(q[0] for q in p) / len(p), sum(q[1] for q in p) / len(p)
        return [(q[0] - mx, q[1] - my) for q in p]
    a, b, best = centred(a), centred(b), float('inf')
    for d in range(0, 360, 2):
        c, s = math.cos(math.radians(d)), math.sin(math.radians(d))
        t = [(x * c - y * s, x * s + y * c) for x, y in a]
        far = max(max(min(math.hypot(x - u, y - v) for u, v in b) for x, y in t), max(min(math.hypot(x - u, y - v) for x, y in t) for u, v in b))
        best = min(best, far)
    return best


def make_stars_plan(seed):
    """Three figures; for each a sky of the true copy, a decoy and filler stars (see the module notes)."""
    S, rng = STARS, _stream(seed, 'stars')
    keys, order = list(STAR_FIGURES), []
    while len(order) < S['rounds']:
        k = keys[_u16(rng) % len(keys)]
        if k not in order:
            order.append(k)
    rounds = []
    for key in order:
        name, points, lines = STAR_FIGURES[key]
        while True:
            decoy = ('mirror', 'odd')[_u16(rng) % 2]
            stars, copies = [], []
            for role in ('true', decoy):
                scale, deg = _pick(rng, *S['scale']), _pick(rng, 0, 359)
                for _ in range(80):
                    r, a = _pick(rng, 0, S['sky'] - 200), math.radians(_pick(rng, 0, 359))
                    cp = _star_copy(points, deg, scale, role == 'mirror', round(r * math.cos(a)), round(r * math.sin(a)))
                    if role == 'odd':
                        j = 1 + _u16(rng) % (len(cp) - 1)
                        if _u16(rng) % 2:
                            d, b = _pick(rng, *S['move']), math.radians(_pick(rng, 0, 359))
                            cp[j][0], cp[j][1] = round(cp[j][0] + d * math.cos(b)), round(cp[j][1] + d * math.sin(b))
                        else:
                            cp[j][2] = 1 if cp[j][2] == 3 else 3
                    if all(S['pole'] <= math.hypot(x, y) <= S['sky'] for x, y, _ in cp) and \
                            all(math.hypot(x - u, y - v) >= S['gap'] for x, y, _ in cp for u, v, _ in stars) and \
                            all(math.hypot(a[0] - b[0], a[1] - b[1]) >= S['gap'] for i, a in enumerate(cp) for b in cp[i + 1:]):
                        break
                else:
                    break
                copies.append(len(stars))
                stars += cp
            if len(copies) < 2 or (decoy == 'mirror' and _star_likeness(stars[:len(points)], stars[len(points):]) < S['mirror_min']):
                continue
            want = len(stars) + S['fill']
            for _ in range(600):
                if len(stars) >= want:
                    break
                r, a = math.isqrt(_pick(rng, 0, 10000) * S['sky'] ** 2 // 10000), math.radians(_pick(rng, 0, 359))
                x, y = round(r * math.cos(a)), round(r * math.sin(a))
                if math.hypot(x, y) >= S['pole'] and all(math.hypot(x - u, y - v) >= S['gap'] for u, v, _ in stars):
                    stars.append([x, y, 1 + (_u16(rng) % 10 > 6)])
            # shuffle the order so a star's index tells nothing
            idx = list(range(len(stars)))
            for i in range(len(idx) - 1, 0, -1):
                j = _u16(rng) % (i + 1)
                idx[i], idx[j] = idx[j], idx[i]
            where = {old: new for new, old in enumerate(idx)}
            rounds.append(dict(figure=key, name=name, decoy=decoy, note=_pick(rng, 0, 359), sketch=[list(p) for p in points],
                               lines=[list(l) for l in lines], stars=[stars[old] for old in idx],
                               edges=[[where[a], where[b]] for a, b in lines], start=where[lines[0][0]],
                               decoy_stars=sorted(where[copies[1] + i] for i in range(len(points)))))
            break
    return dict(v=S['v'], a0=_pick(rng, 0, 359), rounds=rounds)


def stars_start(plan):
    """``found`` is the round under way (all of them when the map is done); ``done_at`` is when the last figure was finished."""
    return dict(found=0, pen=None, lit=[], drawn=[], lines=0, blots=0, done_at=None)


def stars_over(plan, st):
    return st['found'] >= len(plan['rounds'])


def stars_tap(plan, st, ms, star):
    """One tap at ``ms`` on a star of the current round: 'start', 'line', 'move', 'blot', or 'done' when the line finishes the figure
    (the next round begins)."""
    r = plan['rounds'][st['found']]
    if st['pen'] is None:
        if star != r['start']:
            st['blots'] += 1
            return 'blot'
        st['pen'], st['lit'] = star, [star]
        return 'start'
    for i, (a, b) in enumerate(r['edges']):
        if i not in st['drawn'] and {a, b} == {st['pen'], star}:
            st['drawn'].append(i)
            st['lines'] += 1
            st['pen'] = star
            if star not in st['lit']:
                st['lit'].append(star)
            if len(st['drawn']) < len(r['edges']):
                return 'line'
            st.update(found=st['found'] + 1, pen=None, lit=[], drawn=[], done_at=ms)
            return 'done'
    if star in st['lit']:
        st['pen'] = star
        return 'move'
    st['blots'] += 1
    return 'blot'


def stars_score(plan, st):
    total = sum(len(r['edges']) for r in plan['rounds'])
    return max(0, 1000 * st['lines'] // total - STARS['blot'] * st['blots'])


def stars_result(plan, log):
    """Server replay -> {score, end, found, lines, total, blots} or None when the log breaks the rules."""
    S = STARS
    if not (isinstance(log, dict) and set(log) == {'v', 'taps', 'end'} and type(log['v']) is int and log['v'] == S['v']):
        return None
    taps, end = log['taps'], log['end']
    if not (isinstance(taps, list) and type(end) is int and 0 <= end <= S['limit_ms'] and len(taps) <= S['max_taps']):
        return None
    st, prev, rounds = stars_start(plan), None, plan['rounds']
    for tap in taps:
        if not (isinstance(tap, list) and len(tap) == 3 and all(type(x) is int for x in tap)):
            return None
        ms, rd, star = tap
        if stars_over(plan, st) or rd != st['found'] or not (0 <= ms <= end and 0 <= star < len(rounds[rd]['stars'])):
            return None
        if prev is not None and ms - prev < S['tap_gap'] or st['done_at'] is not None and ms - st['done_at'] < S['swap_ms']:
            return None
        prev = ms
        stars_tap(plan, st, ms, star)
    return dict(score=stars_score(plan, st), end=end, found=st['found'], lines=st['lines'], total=sum(len(r['edges']) for r in rounds),
                blots=st['blots'])

# ------------------------------------------------------------------------------------------------ hooks for trip_games
MAKERS = dict(weave=lambda s: make_weave_plan(s), root=lambda s: make_root_plan(s), split=lambda s: make_split_plan(s),
              shoal=lambda s: make_shoal_plan(s), herd=lambda s: make_herd_plan(s), cones=lambda s: make_cones_plan(s),
              stars=lambda s: make_stars_plan(s))
RESULTS = dict(weave=lambda p, l: weave_result(p, l), root=lambda p, l: root_result(p, l), split=lambda p, l: split_result(p, l),
               shoal=lambda p, l: shoal_result(p, l), herd=lambda p, l: herd_result(p, l),
               cones=lambda p, l: cones_result(p, l), stars=lambda p, l: stars_result(p, l))


def make_plan(kind, seed):
    return MAKERS[kind](seed)


def result(kind, plan, log):
    return RESULTS[kind](plan, log)


def summary(kind, res):
    """What the trip keeps after the game (shown in the result card)."""
    if kind == 'weave':
        return dict(taps=res['taps'], woven=res['woven'])
    if kind == 'split':
        return dict(blocks=res['blocks'], cuts=res['cuts'], wedges=res['wedges'])
    if kind == 'shoal':
        return dict(caught=res['caught'], throws=res['throws'])
    if kind == 'herd':
        return dict(penned=res['penned'], whistles=res['whistles'])
    if kind == 'cones':
        return dict(caught=res['caught'], hits=res['hits'], perfect=res['perfect'])
    if kind == 'stars':
        return dict(found=res['found'], lines=res['lines'], blots=res['blots'])
    return dict(got=res['got'], lost=res['lost'], total=res['total'])
