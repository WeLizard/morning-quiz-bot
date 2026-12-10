"""Read-only scoped Night City v2 technical checks; never authorizes release."""

from __future__ import annotations

import argparse
import json
import os
import sys
from dataclasses import replace
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from domain.night_case_engine import OPEN_SEATING
from domain.night_case_simulation import SearchBudget, find_witness, run_smoke_policy, seating_plan, seating_report, validate_matrix
from domain.night_case_state import rules_snapshot
from domain.night_case_rules import check_rules
from domain.night_case_v2_format import compile_v2, load_v2

_WORKER = {}


def _seat_worker_init(case_bytes, timezone, seed, budget):
    _WORKER.update(case=compile_v2(load_v2(case_bytes)), rules=rules_snapshot(timezone), seed=seed, budget=budget)


def _seat_worker(job):
    variant_id, seats = job
    result = find_witness(_WORKER["case"], _WORKER["rules"], OPEN_SEATING, variant_id, seed=_WORKER["seed"],
                          budget=_WORKER["budget"], seats=seats)
    return variant_id, seats, result.status, result.reason, round(result.elapsed_seconds, 2)


def check_seats(case_bytes, case, args, budget):
    """П1/П3: a witness for every class of free seatings (seating_plan), searched in parallel processes."""
    from concurrent.futures import ProcessPoolExecutor
    plan = seating_plan(case)
    jobs = [(k.variant_id, k.seats) for k in plan]
    statuses, slow, done, longest = {}, [], 0, 0.0
    with ProcessPoolExecutor(max_workers=args.workers, initializer=_seat_worker_init,
                             initargs=(case_bytes, args.timezone, args.seed, budget)) as pool:
        for variant_id, seats, status, reason, seconds in pool.map(_seat_worker, jobs, chunksize=4):
            statuses[(variant_id, seats)] = status
            longest = max(longest, seconds)
            if status != "found": slow.append({"variant_id": variant_id, "seats": list(seats), "status": status, "reason": reason})
            done += 1
            if done % 200 == 0: print(f"seats: {done}/{len(jobs)}", file=sys.stderr, flush=True)
    # The time budget only stops a runaway search (commands and states are bounded on their own), and parallel
    # workers slow each other down. A class that ran out of time in the pool is searched again alone with
    # --recheck-seconds, so the verdict does not depend on the machine's load or speed. 2026-12-10: Manor v6
    # tables of 10-12 seats take 9-10.5 s alone and failed the 10 s budget; with 60 s every one finds its witness.
    rechecked = [s for s in slow if s["reason"] == "time_budget"]
    if rechecked:
        print(f"seats: {len(rechecked)} class(es) out of time in parallel, searched again one at a time", file=sys.stderr, flush=True)
        _seat_worker_init(case_bytes, args.timezone, args.seed,
                          replace(budget, max_seconds=max(budget.max_seconds, args.recheck_seconds)))
        for item in rechecked:
            variant_id, seats, status, reason, seconds = _seat_worker((item["variant_id"], tuple(item["seats"])))
            statuses[(variant_id, seats)] = status
            item.update(status=status, reason=reason, rechecked_seconds=seconds)
        slow = [s for s in slow if s["status"] != "found"]
    report = seating_report(case, plan, statuses)
    report["rechecked_alone"] = len(rechecked)
    report["not_found"] = slow  # with the reason of each search
    report["bound_heroes"] = {k.variant_id: list(k.bound) for k in plan}
    report["longest_search_seconds"] = longest
    return report


def main(argv=None):
    parser = argparse.ArgumentParser(description="Validate a Night City v2 case without publishing")
    parser.add_argument("case", type=Path)
    parser.add_argument("--scope", required=True, choices=("structure", "rules", "witness", "smoke", "seats"))
    parser.add_argument("--workers", type=int, default=max(1, (os.cpu_count() or 2) - 2),
                        help="processes for --scope seats")
    parser.add_argument("--timezone", default="Europe/Berlin")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--max-commands", type=int, default=2000)
    parser.add_argument("--max-states", type=int, default=5000)
    parser.add_argument("--max-seconds", type=float, default=10.0)
    parser.add_argument("--recheck-seconds", type=float, default=60.0,
                        help="seats: time budget for a class searched again alone after it ran out of time in parallel")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args(argv)
    report = {"scope": args.scope, "scope_passed": False, "publishable": False,
              "checks": {"structure": "not_checked", "rules": "not_checked", "witness": "not_checked", "smoke": "not_checked",
                         "seats": "not_checked", "projections": "not_checked", "human_story": "not_checked",
                         "database": "not_checked"}}
    try:
        budget = SearchBudget(args.max_commands, args.max_states, args.max_seconds)
        if args.seed < 0: raise ValueError("seed must be nonnegative")
        case_bytes = args.case.read_bytes()
        case = compile_v2(load_v2(case_bytes))
        rules = rules_snapshot(args.timezone)
        report["case_id"] = case.case_id
        report["case_hash"] = case.content_hash
        report["rules_hash"] = rules.rules_hash
        report["checks"]["structure"] = "passed"
        if args.scope == "structure":
            report["scope_passed"] = True
        elif args.scope == "rules":
            # Design rules P1-P9 for every case (NIGHT_CITY_MENU_DESIGN.md §2.1).
            result = check_rules(case.document())
            report["rules"] = result["rules"]
            report["checks"]["rules"] = "passed" if result["passed"] else "failed"
            report["scope_passed"] = result["passed"]
        elif args.scope == "witness":
            matrix = validate_matrix(case, rules, seed=args.seed, budget=budget)
            report["checks"]["witness"] = "passed" if matrix.scope_passed else "not_checked"
            report["scope_passed"] = matrix.scope_passed
            report["assumptions"] = matrix.assumptions
            pairs = [(composition, variant["id"]) for variant in case.document()["variants"]
                     for composition in variant["composition_ids"]]
            report["matrix"] = [{"composition_id": composition, "variant_id": variant,
                                 "status": result.status, "reason": result.reason,
                                 "commands": result.commands, "states": result.states,
                                 "elapsed_seconds": result.elapsed_seconds,
                                 "search_elapsed_seconds": result.search_elapsed_seconds,
                                 "replay_elapsed_seconds": result.replay_elapsed_seconds,
                                 "budget_scope": result.budget_scope,
                                 "witness_schema": result.witness.document()["schema"] if result.witness else None,
                                 "trace_hash": result.witness.document()["trace_hash"] if result.witness else None}
                                for (composition, variant), result in zip(pairs, matrix.results)]
        elif args.scope == "seats":
            # П1 «играет столько, сколько пришло» and П3 «без любого одного героя» (NIGHT_CITY_MENU_DESIGN.md §2.1).
            seats = check_seats(case_bytes, case, args, budget)
            report["seats"] = seats
            report["scope_passed"] = seats["P1"]["passed"] and seats["P3"]["passed"]
            report["checks"]["seats"] = "passed" if report["scope_passed"] else "failed"
        else:
            cases = []
            for variant in case.document()["variants"]:
                for composition in variant["composition_ids"]:
                    for policy in ("passive_presence", "absent", "seeded_random"):
                        result = run_smoke_policy(case, rules, composition, variant["id"], policy=policy,
                                                  seed=args.seed, budget=budget)
                        cases.append({"composition_id": composition, "variant_id": variant["id"],
                                      "policy": policy, "status": result.status, "final_code": result.final_code,
                                      "passed": result.passed, "reason": result.reason,
                                      "commands": result.commands, "elapsed_seconds": result.elapsed_seconds})
            report["policies"] = cases
            report["scope_passed"] = bool(cases) and all(x["passed"] for x in cases)
            report["checks"]["smoke"] = "passed" if report["scope_passed"] else "not_checked"
    except Exception as exc:
        report["error"] = {"type": type(exc).__name__, "message": str(exc)}
        report["checks"][args.scope] = "error"
    payload = json.dumps(report, ensure_ascii=False, sort_keys=True, indent=2) + "\n"
    if args.output:
        args.output.write_text(payload, encoding="utf-8")
    else:
        sys.stdout.write(payload)
    return 0 if report["scope_passed"] else 1


if __name__ == "__main__": raise SystemExit(main())
