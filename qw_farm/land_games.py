"""Games of the far lands' short work routes: «Плетёнка» (weave) and «Корень марены» (root).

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
KINDS = ('weave', 'root')


def public_rules():
    return dict(weave=dict(WEAVE), root=dict(ROOT), bonus=BONUS)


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


# ------------------------------------------------------------------------------------------------ hooks for trip_games
def make_plan(kind, seed):
    return make_weave_plan(seed) if kind == 'weave' else make_root_plan(seed)


def result(kind, plan, log):
    return weave_result(plan, log) if kind == 'weave' else root_result(plan, log)


def summary(kind, res):
    """What the trip keeps after the game (shown in the result card)."""
    if kind == 'weave':
        return dict(taps=res['taps'], woven=res['woven'])
    return dict(got=res['got'], lost=res['lost'], total=res['total'])
