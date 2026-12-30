"""A stand-in model provider for the live stand (see stand.py): answers like an OpenAI-compatible server, costs nothing.

    .venv-local/Scripts/python tests/ui/night_case_live/narrator_stub.py [--delay 1.5]

It returns the given facts as a story, marked «[стенд]», so a text that passed through the whole AI path is easy to
tell from the authored one. «Своими словами» it matches to an action by common words. In live talk a hero says the one
thing it knows (or hides) that shares words with the question, so the wiring can be seen without a real model; how alive
the talk is, only a real model shows. Every request (template, facts, size) is written to HOME/narrator_requests.jsonl:
that is the exact material a real model receives, and the measure of what a week of play costs.
"""
import argparse
import json
import re
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import stand  # noqa: E402

PREFIX = re.compile(r'^\[[^\]]*\] ?')


def stems(text):
    return {word[:5] for word in re.findall(r'[а-яё]{4,}', text.lower())}


def choose(payload):
    """Free words of a player: the one action that shares the most word stems with them, or "none" on a tie or no match."""
    said = stems(payload['text'])
    scores = sorted(((len(said & stems(item['label'])), item['selection_id']) for item in payload['choices']), reverse=True)
    clear = scores and scores[0][0] and (len(scores) == 1 or scores[0][0] > scores[1][0])
    return {'request_token': payload['request_token'], 'kind': payload['kind'], 'selection_id': scores[0][1] if clear else 'none'}


MOVES = {'пойду', 'пойти', 'идти', 'осмот', 'обыщу', 'обыск', 'сравн', 'расспр', 'подой', 'загля', 'прове', 'посмо'}


def talk(payload):
    """A line of the live talk. Square brackets are markup to the server, so the stand signs itself in round ones."""
    said = stems((payload['line'] or {}).get('text', ''))
    reply = {'request_token': payload['request_token'], 'kind': payload['kind'], 'used': []}
    if payload['kind'] == 'hero_reply':
        known = [(row['text'], row['id']) for row in payload['you_know']] + [(text, None) for text in payload['you_keep']]
        shown = stems((payload['shown'] or {}).get('text', ''))
        score, text, row = max(((len((said | shown) & stems(text)), text, row) for text, row in known), key=lambda x: x[0], default=(0, '', None))
        words = re.split(r' — |\): |\. ', text, maxsplit=1)[-1] if score else payload['you']['life'].split('. ')[0]
        return {**reply, 'text': f'(стенд) {words}'[:600], 'used': [row] if score and row else []}
    acts = bool(said & {word[:5] for word in MOVES})
    # A note in square brackets («это не доказательство») is for the model alone.
    about = re.sub(r' \[[^\]]*\]', '', payload['news'] or (payload['board'] or payload['happened'] or [payload['story']])[-1])
    # The stand has no imagination: it only marks the place where a real model plays the scene.
    text = 'Тут живой ведущий подведёт к находке.' if acts else payload['start_from'] or f"{'На столе новое' if payload['news'] else 'Вот что уже известно'}: {about}"
    if payload['offers'] and not acts:
        text += ' Что выберете? ' + '; '.join(row['text'] for row in payload['offers']) + '.'
    return {**reply, 'text': f'(стенд) {text}'[:600], 'wants_action': acts and payload['kind'] == 'host_reply',
            'buttons': [] if acts else [row['id'] for row in payload['offers']]}


def answer(payload):
    if payload['kind'] == 'intent_selection':
        return choose(payload)
    if 'talk' in payload:
        return talk(payload)
    facts = [PREFIX.sub('', fact) for fact in payload.get('facts', []) if re.match(r'\[[rc][0-9]{2};', fact)]
    text = '[стенд] ' + ' '.join(fact for fact in facts if fact)
    return {'request_token': payload['request_token'], 'kind': payload['kind'], 'text': text[:3000],
            'references': payload['references'], 'catalog_ids': payload['catalog_ids'][:1]}


class Handler(BaseHTTPRequestHandler):
    delay = 0.0

    def do_POST(self):
        raw = self.rfile.read(int(self.headers.get('content-length') or 0))
        body = json.loads(raw)
        payload = json.loads(body['messages'][-1]['content'])
        time.sleep(self.delay)
        reply = json.dumps(answer(payload), ensure_ascii=False)
        with (stand.HOME / 'narrator_requests.jsonl').open('a', encoding='utf-8') as out:
            out.write(json.dumps({'bytes': len(raw), 'system': body['messages'][0]['content'], 'payload': payload,
                                  'options': {k: v for k, v in body.items() if k != 'messages'}}, ensure_ascii=False) + '\n')
        data = json.dumps({'choices': [{'index': 0, 'finish_reason': 'stop', 'message': {'role': 'assistant', 'content': reply}}],
                           'usage': {'prompt_tokens': len(raw) // 4, 'completion_tokens': len(reply) // 3}}, ensure_ascii=False).encode()
        self.send_response(200)
        self.send_header('content-type', 'application/json')
        self.send_header('content-length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *args):
        pass


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--delay', type=float, default=0.0, help='seconds before the answer, as a real model takes')
    Handler.delay = parser.parse_args().delay
    print(f'narrator stub on {stand.NARRATOR_PORT}', flush=True)
    ThreadingHTTPServer(('127.0.0.1', stand.NARRATOR_PORT), Handler).serve_forever()
