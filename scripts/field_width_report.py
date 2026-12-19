"""How much rocks get in the way of a wide field machine: the server's own field rules on many generated fields.

For every field operation and implement width 1..3 it plays the server's honest planner (``fields.reference_path``, a good
player who never bumps) on fields whose rocks come from ``fields.make_obstacles`` exactly as ``field_start`` makes them, and
reports:

* ``без разворота`` — share of the scored cells a horizontal implement can reach at all (the planner never turns);
* ``недоступно``   — share of the free cells nobody reaches even with the turn (they do not count against the player);
* ``ходов``        — moves of the planner's route (unload/refill events included);
* ``объезды``      — lanes of the snake with a rock in them, where a straight sweep is impossible (a detour or a turn);
* ``качество``     — the planner's score (0..1000) under the run's rules (cultivation and sowing only: the planner
  unloads and refills in one go, the partial transfer of rules=3 wants several, so its harvest/spray scores mean nothing).

Usage::

    python scripts/field_width_report.py                  # 400 fields per operation and width, 1 ha
    python scripts/field_width_report.py --fields 1000 --ha 2

Docs: docs/tasks/FARM_FIELD_TIME_QUALITY.md (the width question, 2026-12-19).
"""
import argparse
import statistics
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from qw_farm import fields as F  # noqa: E402
from qw_farm.catalog import FIELD_W, FIELD_TANK  # noqa: E402


def one(seed, op, width, ha):
    W, H = FIELD_W, FIELD_W * ha
    rocks, weeds = F.make_obstacles(seed, op, W, H, ha)
    field = dict(id='f', w=W, h=H, ha=ha)
    run = dict(op=op, width=width, rocks=rocks, weeds=weeds, rules=F.FIELD_RULES, unload_zone=op in ('harvest', 'spray'),
               sow_reach=op == 'sow', late_repeat=op in ('sow', 'spray'), tank=FIELD_TANK * ha if op == 'spray' else 0, wind=1)
    rset = frozenset(rocks)
    scored = F._rules3_cells(W, H, width, rset)
    flat = F._cells_of(F.reachable_anchors(W, H, width, rset), W, width) - rset
    free = W * H - len(rocks)
    path = F.reference_path(field, run)
    result = F.simulate_full(field, run, path)
    pitch = width + 1 if op == 'sow' else width
    lanes = sorted({min(k * pitch, W - width) for k in range(-(-W // pitch))})
    blocked = sum(any(x <= r % W < x + width for r in rocks) for x in lanes)
    return dict(flat=len(flat & scored) / max(1, len(scored)), lost=(free - len(scored)) / free, moves=len(path),
                detours=blocked, lanes=len(lanes), score=result['score'] if result else 0)


def main():
    ap = argparse.ArgumentParser(description='How much rocks get in the way of a wide field machine.')
    ap.add_argument('--fields', type=int, default=400)
    ap.add_argument('--ha', type=int, default=1)
    a = ap.parse_args()
    print(f'{a.fields} полей по {a.ha} га на каждую работу и ширину; честный планировщик сервера, без ударов\n')
    print(f'{"работа":<11}{"шир.":>5}{"без разворота":>15}{"недоступно":>12}{"ходов":>8}{"объезды":>12}{"качество":>10}{"<1000":>8}')
    for op in ('cultivate', 'sow', 'harvest', 'spray'):
        for width in (1, 2, 3):
            rows = [one(f'width-report:{op}:{i}', op, width, a.ha) for i in range(a.fields)]
            mean = lambda k: statistics.mean(r[k] for r in rows)
            short = sum(r['score'] < 1000 for r in rows) / len(rows)
            # the planner unloads the combine and refills the sprayer in one go, the partial transfer of rules=3 wants
            # several: its harvest and spray scores say nothing about a player, so they are not printed
            q = f'{mean("score"):>10.0f}{short * 100:>7.0f}%' if op in ('cultivate', 'sow') else f'{"—":>10}{"—":>8}'
            print(f'{op:<11}{width:>5}{mean("flat") * 100:>14.1f}%{mean("lost") * 100:>11.1f}%{mean("moves"):>8.1f}'
                  f'{mean("detours"):>7.1f} из {rows[0]["lanes"]}{q}')
        print()


if __name__ == '__main__':
    main()
