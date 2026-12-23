"""A trial of one narrator model before it meets the players.

The admin sees what the model makes of a few moments of the case next to the authored text, with the time and the
tokens spent. The moments go through the same context builder, instructions, network gateway and answer checks as in
a party, so a model that passes here works there. Nothing is written: no game, no job, no quota.
"""
from __future__ import annotations

import asyncio
import json
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path
from uuid import UUID, uuid4

from application.night_case_ai_dispatch import RENDER_SYSTEM, NightCaseAIDispatcher
from application.night_case_director import director_cast
from config.night_case_ai import ProfileRegistry, ProfileRevision
from domain.night_case_director import AuthorizedSource, SafeRecord, build_frozen_context, refusal
from domain.night_case_narrative import NarrativeJob, validate_narrative_result
from domain.night_case_text import Renderer
from infrastructure.night_ai_adapters import AdapterError, BoundedResponse, answer_json, build_inference
from infrastructure.night_ai_gateway import DispatchAuthorization, NetworkBudget, TicketFactory
from storage.night_ai_dispatch import DispatchSource
from storage.night_cases import canonical_json

SAMPLE_CASE = Path(__file__).resolve().parents[1] / 'content' / 'night_city' / 'manor_lake.case.json'
_ACCOUNT = '00000000-0000-4000-8000-000000000001'
_AUDIENCE = 'account:' + _ACCOUNT


@dataclass(frozen=True)
class Sample:
    title: str
    original: str
    job: NarrativeJob


@lru_cache(maxsize=1)
def sample_case():
    return json.loads(SAMPLE_CASE.read_text(encoding='utf-8'))


def samples(case_doc, now) -> tuple[Sample, ...]:
    """A scene for everyone, a hero's answer and one player's recap, taken from the case itself."""
    talk = case_doc['dialogues'][0]
    option = talk['nodes'][0]['options'][0]
    # The reader is a woman when the case has one: the form of address is the first thing a model gets wrong.
    reader = next((c['id'] for c in case_doc['characters'] if c['gender'] == 'f' and c['id'] != talk['character']),
                  case_doc['characters'][0]['id'])
    doc = {'players': [{'account_id': _ACCOUNT, 'character_id': reader, 'name': ''}], 'npcs': []}
    render = Renderer(case_doc, doc, reader)
    look = lambda character: render.looks[character]['title']
    scene = render.text(case_doc['events'][0]['body']['text'])
    answer = render.text(option['outcomes'][0]['body']['text'])
    proofs = [o for o in case_doc['observations'] if o['kind'] == 'proof' and 'item' in (o.get('subject') or {})][:2]
    claim = next(o for o in case_doc['observations'] if o['kind'] == 'claim' and o.get('speaker'))
    finder = next(c['id'] for c in case_doc['characters'] if c['id'] not in {reader, claim['speaker'], talk['character']})
    text = lambda o: render.text(o['body']['text'])

    def sample(title, original, source, records, cast):
        context = build_frozen_context(source, records, (), case_hash='0' * 64, ruleset_version='core/2',
            fallback=original, created_at=now, closes_at=now + timedelta(minutes=30), cast=cast)
        return Sample(title, original, context.narrative_job(job_id='probe'))

    recap = (SafeRecord('event', 'scene', 'scene', scene, 'public', 1),
             SafeRecord('observation', proofs[0]['id'], 'proof', text(proofs[0]), _AUDIENCE, 1, 'own'),
             SafeRecord('observation', proofs[1]['id'], 'proof', text(proofs[1]), 'public', 1, 'board',
                        publisher_title=look(finder)),
             SafeRecord('observation', claim['id'], 'claim', text(claim), _AUDIENCE, 1, 'own', look(claim['speaker'])))
    found = tuple(o['id'] for o in (*proofs, claim))
    return (
        sample('Сцена для всех', scene, AuthorizedSource('scene_narration', 'scene', 'public', 1, None, (), (), scene), (),
               director_cast(case_doc, doc)),
        sample(f"Ответ героя: {look(talk['character'])}", answer,
               AuthorizedSource('npc_reply', 'talk', _AUDIENCE, 1, None, ('talk',), (), answer, look(talk['character']),
                                question=option['label']), (),
               director_cast(case_doc, doc, audience_key=_AUDIENCE, heroes=(talk['character'],))),
        sample(f'Итог вечера: {look(reader)}', '\n'.join(r.body for r in recap),
               AuthorizedSource('window_digest', 'recap', _AUDIENCE, 2, 1, ('scene', 'own', 'board'), found, '',
                                told_event_ids=('scene',)), recap,
               director_cast(case_doc, doc, audience_key=_AUDIENCE, observation_ids=found)),
    )


class NarratorProbe:
    def __init__(self, registry: ProfileRegistry, gateway, *, clock=lambda: datetime.now(timezone.utc),
                 monotonic=time.monotonic, case_loader=sample_case):
        self.registry, self.gateway, self.clock, self.monotonic, self.case_loader = registry, gateway, clock, monotonic, case_loader

    async def run(self, profile: ProfileRevision, secret: bytes | None):
        rows = await asyncio.gather(*(self._one(profile, secret, sample) for sample in samples(self.case_loader(), self.clock())))
        return {'model_id': profile.document()['model_id'], 'provider': (profile.document()['routing'] or {}).get('provider'),
                'samples': list(rows)}

    async def _one(self, profile, secret, sample):
        row = {'kind': sample.job.kind, 'title': sample.title, 'original': sample.original, 'text': None,
               'error': None, 'http_status': None, 'seconds': None, 'usage': None}
        document = profile.document()
        if document['preset'] == 'gigachat':   # needs its own token exchange, which only a party has
            return {**row, 'error': 'unsupported_preset'}
        payload = sample.job.provider_payload
        now, started = self.clock(), self.monotonic()
        try:
            wire = build_inference(profile, self.registry, system=RENDER_SYSTEM,
                user=canonical_json(payload, max_bytes=32768).decode(), secret=secret, access_token=None,
                max_output_tokens=document['generation']['max_output_tokens'],
                output_schema=NightCaseAIDispatcher._output_schema(DispatchSource('render', 'probe'), payload))
        except AdapterError as error:
            return {**row, 'error': error.code}
        permit, nonce, deadline = uuid4(), uuid4(), now + timedelta(seconds=12)
        credential = UUID(document['credential_id']) if document['credential_id'] else None
        ticket = TicketFactory().issue(DispatchAuthorization(permit, nonce, profile.config_hash, credential, deadline, now),
            NetworkBudget.create(permit, nonce, now, deadline, now_utc=now, monotonic_now=started), wire)
        outcome = await self.gateway.exchange(ticket)
        row['seconds'] = round(self.monotonic() - started, 1)
        if type(outcome) is not BoundedResponse:
            return {**row, 'error': outcome.code, 'http_status': outcome.http_status}
        row['usage'] = outcome.usage
        try:
            answer = answer_json(outcome.text)
        except (AdapterError, UnicodeError):
            return {**row, 'error': 'not_json', 'text': outcome.text[:2000]}
        # The text is shown even when a party would not take it: the admin must see what is wrong with it.
        told = answer.get('text') if type(answer) is dict else None
        row['text'] = told[:4000] if type(told) is str else outcome.text[:2000]
        decision = validate_narrative_result(sample.job, answer, now=self.clock())
        if decision.source != 'candidate' or decision.catalog_ids:
            return {**row, 'error': 'contract'}
        return {**row, 'error': refusal(decision.text, sample.job.view.facts)}
