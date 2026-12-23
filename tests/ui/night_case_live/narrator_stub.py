"""A stand-in model provider for the live stand (see stand.py): answers like an OpenAI-compatible server, costs nothing.

    .venv-local/Scripts/python tests/ui/night_case_live/narrator_stub.py [--delay 1.5]

It returns the given facts as a story, marked «[стенд]», so a text that passed through the whole AI path is easy to
tell from the authored one. Every request (template, facts, size) is written to HOME/narrator_requests.jsonl: that is
the exact material a real model receives, and the measure of what a week of play costs.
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


def answer(payload):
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
