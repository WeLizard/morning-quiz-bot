"""Narration worker over the real dispatch stack in an owned PG schema, fake provider only.

Covers the wired path: a player transition enqueues the director's render job, the
worker sends it through the reviewed gateway, history carries the job reference and
the player reads the AI text; authored-only jobs never reach the network.
"""
import os
import unittest
from uuid import uuid4

from sqlalchemy import select

from application.night_case_ai_narration import NightAINarrationWorker
from storage.models import NightRenderJob, NightRendering
from storage.night_ai_models import NightAIJobBinding


class NarrationWorkerPostgresTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        from tests.night_case_test_database import night_case_test_url
        if os.getenv('TEST_DATABASE_URL') != night_case_test_url():
            raise RuntimeError('narration PG requires TEST_DATABASE_URL to match the guarded Night Case URL')
        from tests.test_night_ai_dispatch_application_postgres import DispatchApplicationPostgresTests
        self.base = DispatchApplicationPostgresTests('test_scene_dispatch_comes_from_legal_published_proofs')
        await self.base.asyncSetUp()
        self.addAsyncCleanup(self.base.cleanup)
        self.worker = NightAINarrationWorker(self.base.db, self.base.dispatcher, clock=lambda: self.base.now, owner='narrator:test')

    async def scene(self, game):
        async with self.base.db.transaction() as s:
            return await s.scalar(select(NightRenderJob).where(NightRenderJob.game_id == game,
                                                               NightRenderJob.kind == 'scene_narration'))

    async def test_worker_renders_ai_scene_and_player_reads_it_through_history(self):
        base = self.base
        game, _ = await base.start()
        base.narrate = True
        await base.open_route(game)
        job = await self.scene(game)
        self.assertIsNotNone(job)
        self.assertEqual(await self.worker.due_jobs(base.now), [job.job_id])
        counts = await self.worker.run_once()
        self.assertEqual(counts.get('completed'), 1, counts)
        self.assertTrue(base.backend.calls, 'the gateway reached the (fake) provider')
        self.assertNotIn('PRIVATE_CANARY_', str(base.backend.payloads))
        self.assertEqual(await self.worker.due_jobs(base.now), [], 'a rendered job is not sent again')
        async with base.db.transaction() as s:
            page = await base.service(s).history(account_id=base.owner, game_id=game, stream='public')
        refs = [item['job_id'] for item in page['items'] if 'job_id' in item]
        self.assertIn(job.job_id, refs)
        async with base.db.transaction() as s:
            shown = await base.service(s).get_rendering(account_id=base.accounts[1], game_id=game, job_id=job.job_id)
        self.assertEqual(shown['source'], 'ai')
        calls = len(base.backend.calls)
        self.assertEqual(await self.worker.run_once(), {})
        self.assertEqual(len(base.backend.calls), calls)

    async def test_authored_assignment_is_never_dispatched(self):
        base = self.base
        game, _ = await base.start()
        base.narrate = True
        async with base.db.transaction() as s:
            from storage.night_ai_models import NightAIGameControl
            control = await s.get(NightAIGameControl, game)
        # The starter turns the narrator off: new jobs are assigned to authored text.
        async with base.db.transaction() as s:
            await base.ai(s).use_authored(account_id=base.owner, game_id=game, expected_epoch=control.epoch,
                                      client_request_id=uuid4().hex)
        await base.open_route(game)
        job = await self.scene(game)
        async with base.db.transaction() as s:
            assignment = await s.get(NightAIJobBinding, job.job_id)
        self.assertIsNone(assignment.binding_id)
        self.assertEqual(await self.worker.due_jobs(base.now), [])
        self.assertEqual(await self.worker.run_once(), {})
        self.assertEqual(base.backend.calls, [])
        async with base.db.transaction() as s:
            self.assertIsNone(await s.get(NightRendering, job.job_id))


if __name__ == '__main__':
    unittest.main()
