"""validate_night_case_v2 --scope seats: a class that ran out of time among parallel workers is searched again alone."""
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

import validate_night_case_v2 as validator  # noqa: E402

PLAN = [SimpleNamespace(variant_id="variant_a", seats=("cook",), members=[("cook",)], bound=()),
        SimpleNamespace(variant_id="variant_a", seats=("maid",), members=[("maid",)], bound=()),
        SimpleNamespace(variant_id="variant_b", seats=("lawyer",), members=[("lawyer",)], bound=())]
POOL = {("variant_a", ("cook",)): ("found", "replay_solved"),
        ("variant_a", ("maid",)): ("inconclusive", "time_budget"),  # slow only under load
        ("variant_b", ("lawyer",)): ("inconclusive", "no_progress")}  # a real dead end
ALONE = {("variant_a", ("maid",)): ("found", "replay_solved"),
         ("variant_b", ("lawyer",)): ("inconclusive", "no_progress")}


class FakePool:
    def __init__(self, **_): pass
    def __enter__(self): return self
    def __exit__(self, *_): return False

    def map(self, _worker, jobs, chunksize=1):
        for variant_id, seats in jobs:
            yield (variant_id, seats, *POOL[(variant_id, seats)], 11.0)


class SeatsRecheck(unittest.TestCase):
    def test_out_of_time_in_the_pool_is_searched_alone_and_a_dead_end_stays_failed(self):
        alone = []

        def worker(job):
            alone.append(job)
            return (*job, *ALONE[job], 4.0)

        def report(case, plan, statuses):
            return {"P1": {"failed": [k for k in statuses if statuses[k] != "found"]}}

        args = SimpleNamespace(workers=2, timezone="Europe/Berlin", seed=42, recheck_seconds=60.0)
        with mock.patch("concurrent.futures.ProcessPoolExecutor", FakePool), \
                mock.patch.object(validator, "seating_plan", return_value=PLAN), \
                mock.patch.object(validator, "seating_report", side_effect=report), \
                mock.patch.object(validator, "_seat_worker_init") as init, \
                mock.patch.object(validator, "_seat_worker", side_effect=worker):
            result = validator.check_seats(b"", None, args, validator.SearchBudget(2000, 5000, 10.0))
        self.assertEqual(alone, [("variant_a", ("maid",))])  # only the one that ran out of time
        self.assertEqual(init.call_args.args[3].max_seconds, 60.0)  # alone, with the longer budget
        self.assertEqual(result["rechecked_alone"], 1)
        self.assertEqual(result["P1"]["failed"], [("variant_b", ("lawyer",))])
        self.assertEqual([s["seats"] for s in result["not_found"]], [["lawyer"]])


if __name__ == "__main__":
    unittest.main()
