"""Night AI narration worker: turns AI-assigned render jobs into texts.

Runs in the game worker process next to the deadline worker, never in an HTTP
request. One pass expires lost leases, then hands each open job that the
director assigned to a binding to ``NightCaseAIDispatcher.dispatch``. The
dispatcher owns every check (grant, epoch, quotas, egress, late-result fence)
and the first-write-wins rendering; this loop only finds work. A reader that
opens the scene first still wins with the authored text, as the contract says.
"""
from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy import case, exists, select

from application.night_case_ai_dispatch import WorkerPrincipal
from storage.models import NightRenderJob, NightRendering
from storage.night_ai_dispatch import DispatchSource
from storage.night_ai_models import NightAIJobBinding

logger = logging.getLogger(__name__)
OPEN_STATUSES = ('pending', 'retry')
# One request at a time per party: a hero's answer must not queue behind the recaps of the whole table.
URGENCY = {'npc_reply': 0, 'scene_narration': 1, 'window_digest': 2, 'story_offer': 3}


def _utc_now():
    return datetime.now(timezone.utc)


class NightAINarrationWorker:
    def __init__(self, database, dispatcher, *, clock=_utc_now, owner=None, batch_size=8):
        if type(batch_size) is not int or not 1 <= batch_size <= 20:
            raise ValueError('invalid_narration_batch')
        self.database, self.dispatcher, self.clock, self.batch_size = database, dispatcher, clock, batch_size
        self.owner = owner or 'night-narrator-' + uuid4().hex
        self.actor = WorkerPrincipal(self.owner)

    async def due_jobs(self, now):
        """Open AI-assigned jobs without a committed rendering: what a player is waiting for first, then by expiry."""
        async with self.database.transaction() as session:
            rows = await session.scalars(select(NightRenderJob.job_id)
                .join(NightAIJobBinding, NightAIJobBinding.job_id == NightRenderJob.job_id)
                .where(NightAIJobBinding.binding_id.is_not(None), NightRenderJob.status.in_(OPEN_STATUSES),
                       NightRenderJob.expires_at > now,
                       ~exists().where(NightRendering.job_id == NightRenderJob.job_id))
                .order_by(case(URGENCY, value=NightRenderJob.kind, else_=len(URGENCY)),
                          NightRenderJob.expires_at, NightRenderJob.job_id).limit(self.batch_size))
            return list(rows.all())

    async def run_once(self, *, now=None):
        """One pass; returns counts by dispatch status. Never raises for one bad job."""
        counts, tried = {}, set()
        try:
            expired = await self.dispatcher.expire_due(actor=self.actor)
            if expired['expired']:
                counts['expired'] = expired['expired']
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.warning('Night narration lease cleanup failed; will retry')
        while len(tried) < self.batch_size:
            # Asked again before every request: an answer takes seconds, and a more urgent job may have come.
            job_id = next((j for j in await self.due_jobs(now or self.clock()) if j not in tried), None)
            if job_id is None:
                break
            tried.add(job_id)
            try:
                result = await self.dispatcher.dispatch(DispatchSource('render', job_id), actor=self.actor, worker_id=self.owner)
                status = result.status
            except asyncio.CancelledError:
                raise
            except Exception as error:
                # Job ids and provider text stay out of the log; the class is enough.
                logger.warning('Night narration job failed: %s', type(error).__name__)
                status = 'error'
            counts[status] = counts.get(status, 0) + 1
        return counts

    async def run_forever(self, stopping: asyncio.Event, *, interval=2.0):
        while not stopping.is_set():
            try:
                await self.run_once()
            except asyncio.CancelledError:
                raise
            except Exception as error:
                logger.warning('Night narration pass failed (%s); will retry after the interval', type(error).__name__)
            try:
                await asyncio.wait_for(stopping.wait(), timeout=interval)
            except TimeoutError:
                pass
