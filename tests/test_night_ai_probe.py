"""The operator's trial of a narrator model: ready models, the samples, what is accepted and what is shown."""
import asyncio
import json
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

from application.night_case_ai_probe import NarratorProbe, sample_case, sample_voices, samples, talk_samples
from config.night_case_ai import build_profile
from config.night_case_ai_runtime import load_manifest
from domain.night_case_director import refusal, strays_from
from infrastructure.night_ai_adapters import AdapterError, BoundedResponse, answer_json
from infrastructure.night_ai_gateway import TransportFailure

NOW = datetime(2026, 12, 23, 12, tzinfo=timezone.utc)
MANIFEST = Path(__file__).resolve().parents[1] / 'config' / 'night_ai_manifest.json'


def manifest():
    return load_manifest(MANIFEST.read_bytes(), expected_environment_id='mqb-rehearsal',
                         manual_presets=frozenset({'openrouter'}))


class Gateway:
    """Answers with ``reply(payload)``; keeps every request body."""
    def __init__(self, reply):
        self.reply, self.bodies, self.headers = reply, [], []

    async def exchange(self, ticket):
        body = json.loads(ticket.wire.body)
        self.bodies.append(body); self.headers.append(dict(ticket.wire.headers))
        answer = self.reply(json.loads(body['messages'][1]['content']))
        return answer if isinstance(answer, TransportFailure) else BoundedResponse(answer, {'input_tokens': 900, 'output_tokens': 120})


def told(payload, **changes):
    if 'talk' in payload:
        host = {'wants_action': False, 'buttons': []} if payload['kind'] != 'hero_reply' else {}
        return json.dumps({'request_token': payload['request_token'], 'kind': payload['kind'], 'text': 'За окном метёт, и свеча дрожит.',
                           'used': [], **host, **changes}, ensure_ascii=False)
    text = {'scene_narration': 'Метель замела тропу к лодочному.',
            'npc_reply': '— Обошла дом в одиннадцать, милочка. Ключи под подушкой.',
            'window_digest': 'Ты нашла запасной ключ, а Адвокат показал всем план кладки.'}[payload['kind']]
    return json.dumps({'request_token': payload['request_token'], 'kind': payload['kind'], 'text': text,
                       'references': payload['references'][:1], 'catalog_ids': [], **changes}, ensure_ascii=False)


class ReadyModelTests(unittest.TestCase):
    def test_every_ready_model_builds_a_profile_with_its_own_host(self):
        loaded = manifest()
        self.assertGreaterEqual(len(loaded.ready_models), 3)
        for row in (m.document() for m in loaded.ready_models):
            fields = {name: 'b1gfolder' for name in row['asks']}
            profile = build_profile(registry=loaded.registry, credential_id=uuid4(), project_fields=fields, **row['settings']).document()
            self.assertEqual(profile['endpoint']['policy_id'], 'cloud:' + profile['preset'])
            self.assertEqual(profile['capabilities']['json_output'], row['settings']['json_output'])
            self.assertNotIn('{', profile['model_id'])
            self.assertTrue(row['label'])

    def test_the_table_is_offered_only_providers_that_answer_this_server(self):
        # OpenRouter refuses servers in Russia with any key; the manual list of the server still names it.
        registry = manifest().registry
        self.assertTrue(registry.cloud_open('yandex') and registry.cloud_open('deepseek'))
        self.assertFalse(registry.cloud_open('openrouter'))

    def test_models_belong_to_version_two_only(self):
        doc = json.loads(MANIFEST.read_text(encoding='utf-8'))
        for change in ({'manifest_version': 1}, {'manifest_version': 3}, {'models': None}):
            with self.assertRaises(ValueError):
                load_manifest(json.dumps({**doc, **change}).encode(), expected_environment_id='mqb-rehearsal')
        routed = json.loads(json.dumps(doc)); routed['models'][0]['provider'] = 'company/fp8'
        with self.assertRaises(ValueError):
            load_manifest(json.dumps(routed).encode(), expected_environment_id='mqb-rehearsal')


class ProbeTests(unittest.TestCase):
    def run_probe(self, reply):
        loaded = manifest()
        profile = build_profile(registry=loaded.registry, credential_id=uuid4(), project_fields={'folder_id': 'b1gfolder'},
                                **loaded.ready_models[0].settings)
        gateway = Gateway(reply)
        result = asyncio.run(NarratorProbe(loaded.registry, gateway, clock=lambda: NOW).run(profile, b'sk-trial-key'))
        return result, gateway

    def test_samples_carry_the_premise_the_reader_and_the_question(self):
        rows = samples(sample_case(), NOW)
        self.assertEqual([r.job.kind for r in rows], ['scene_narration', 'npc_reply', 'window_digest'])
        scene, talk, recap = (' '.join(r.job.view.facts) for r in rows)
        for facts in (scene, talk, recap): self.assertIn('[дело; ', facts)
        self.assertNotIn('[слушатель; ', scene)
        self.assertIn('[слушатель; ', talk); self.assertIn('женщина', talk); self.assertIn('[вопрос слушателя] ', talk)
        self.assertIn('находка слушателя', recap); self.assertIn('на общей доске, от героя: ', recap)

    def test_talk_samples_ask_a_hero_and_the_host_as_the_game_does(self):
        rows = talk_samples(sample_case(), sample_voices())
        self.assertEqual({r.kind for r in rows}, {'hero_reply', 'host_reply'})
        for row in rows:
            self.assertEqual(row.payload['line']['text'], row.asked)
            self.assertIn(row.title.split(': ')[1], ('Сторож', 'Ведущий'))
        self.assertNotIn('ты и держишь хозяина', json.dumps([r.payload for r in rows], ensure_ascii=False))

    def test_a_good_model_is_accepted_and_the_key_never_comes_back(self):
        result, gateway = self.run_probe(told)
        self.assertEqual([r['error'] for r in result['samples']], [None] * 8)
        self.assertTrue(all(r['text'] and (r['original'] or r['asked']) and r['usage'] for r in result['samples']))
        self.assertEqual([bool(r['asked']) for r in result['samples']], [False] * 3 + [True] * 5)
        systems = [b['messages'][0]['content'] for b in gateway.bodies]
        self.assertEqual(len(set(systems)), 3, 'the story, a hero and the host have their own instructions')
        self.assertEqual(result['model_id'], 'gpt://b1gfolder/deepseek-v4.1-flash')
        self.assertNotIn('sk-trial-key', json.dumps(result))
        self.assertTrue(all(b['reasoning_effort'] == 'none' and 'provider' not in b for b in gateway.bodies))
        self.assertTrue(all(h[b'openai-project'] == b'b1gfolder' for h in gateway.headers))
        self.assertTrue(all(h[b'authorization'] == b'Bearer sk-trial-key' for h in gateway.headers))

    def test_a_rejected_answer_is_shown_with_its_reason(self):
        invented, _ = self.run_probe(lambda p: told(p, text='Ночью приехал инспектор Лестрейд.'))
        self.assertEqual([r['error'] for r in invented['samples']], ['invented'] * 3 + ['reply'] * 5)
        self.assertTrue(all('Лестрейд' in r['text'] for r in invented['samples']))
        prose, _ = self.run_probe(lambda p: 'Просто рассказ без JSON.')
        self.assertEqual({r['error'] for r in prose['samples']}, {'not_json'})
        unpaid, _ = self.run_probe(lambda p: TransportFailure('invalid_response', 402))
        self.assertEqual({(r['error'], r['http_status']) for r in unpaid['samples']}, {('invalid_response', 402)})


class InventionGuardTests(unittest.TestCase):
    FACTS = ('[дело; Хозяин исчез] Усадьба «Сосновый мыс» под Сортавалой, 1936 год.',
             '[r01; событие; роль: Экономка] — Обошла дом в 11.', '[герой; Экономка] Агата Карловна Линд, 55 лет.')

    def test_inflected_names_and_known_numbers_pass(self):
        for text in ('В 11 часов ты встретил Агату Карловну.', 'Метель. Дорога к Сортавале закрыта.',
                     '— Обошла дом, — говорит Экономка. — В 11, как всегда.', 'Она смотрит на Вас строго.',
                     'В одиннадцать вечера она обошла дом.'):
            self.assertFalse(strays_from(text, self.FACTS), text)

    def test_inventions_and_slips_are_refused(self):
        for text in ('В 12 часов пробили часы.', 'В три часа ночи пробили часы.', 'Рядом стоял Ватсон.', 'Она молчит 沉默 и ждёт.', 'До города не dobrаться.', 'Дом стоит silent и тёмен.', 'По [r01] всё ясно.',
                     'Silence in the house.', 'Смотри r01 и c02.'):
            self.assertTrue(strays_from(text, self.FACTS), text)
        self.assertEqual(refusal('<b>Дом</b> молчит.', self.FACTS), 'markup')
        self.assertIsNone(refusal('Дом молчит.', self.FACTS))

    def test_fenced_json_is_read_and_loose_prose_is_not(self):
        self.assertEqual(answer_json('```json\n{"a":1}\n```'), {'a': 1})
        self.assertEqual(answer_json('{"a":1}'), {'a': 1})
        with self.assertRaises(AdapterError): answer_json('Вот ответ: {"a":1}')


if __name__ == '__main__':
    unittest.main()
