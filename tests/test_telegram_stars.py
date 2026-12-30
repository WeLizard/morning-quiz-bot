"""The payment link of Telegram Stars: what is asked for and what a refusal of Telegram turns into. No network."""
import asyncio
import json
import unittest

import httpx

from web.telegram_stars import TelegramStars


class TelegramStarsTests(unittest.TestCase):
    def ask(self, answer, **changed):
        self.sent = []

        def handler(request):
            self.sent.append(request)
            now = answer.pop(0) if isinstance(answer, list) else answer
            if isinstance(now, Exception):
                raise now
            return now

        async def run():
            async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
                return await TelegramStars('1:TOKEN', client=client).link(
                    **{'title': 'ИИ-ведущий Синтетик', 'description': 'Одна партия', 'payload': 'purchase-id', 'stars': 100, **changed})
        return asyncio.run(run())

    def test_the_link_takes_stars_once(self):
        link = self.ask(httpx.Response(200, json={'ok': True, 'result': 'https://t.me/$abc'}))
        self.assertEqual(link, 'https://t.me/$abc')
        self.assertEqual(self.sent[0].url.path, '/bot1:TOKEN/createInvoiceLink')
        body = json.loads(self.sent[0].content)
        self.assertEqual((body['currency'], body['provider_token'], body['payload']), ('XTR', '', 'purchase-id'))
        self.assertEqual(body['prices'], [{'label': 'ИИ-ведущий Синтетик', 'amount': 100}])
        self.assertNotIn('subscription_period', body)

    def test_long_names_fit_the_limits_of_telegram(self):
        self.ask(httpx.Response(200, json={'ok': True, 'result': 'https://t.me/$abc'}), title='Я' * 60, description='д' * 400)
        body = json.loads(self.sent[0].content)
        self.assertEqual((len(body['title']), len(body['description']), len(body['prices'][0]['label'])), (32, 255, 32))

    def test_no_link_instead_of_an_error(self):
        for answer in (httpx.Response(400, json={'ok': False, 'description': 'Bad Request'}), httpx.Response(502, text='<html>'),
                       httpx.Response(200, json={'ok': True, 'result': None}), httpx.Response(200, json=[]), httpx.ConnectTimeout('slow')):
            with self.subTest(answer=repr(answer)), self.assertLogs('web.telegram_stars', 'WARNING') as logs:
                self.assertIsNone(self.ask(answer))
                self.assertNotIn('TOKEN', ' '.join(logs.output))

    def test_a_slow_road_is_tried_once_more_and_a_refusal_is_not(self):
        good = httpx.Response(200, json={'ok': True, 'result': 'https://t.me/$abc'})
        with self.assertLogs('web.telegram_stars', 'WARNING'):
            self.assertEqual(self.ask([httpx.ConnectTimeout('slow'), good]), 'https://t.me/$abc')
        self.assertEqual(len(self.sent), 2)
        with self.assertLogs('web.telegram_stars', 'WARNING'):
            self.assertIsNone(self.ask([httpx.Response(400, json={'ok': False, 'description': 'Bad Request'}), good]))
        self.assertEqual(len(self.sent), 1, 'Telegram has said no')


if __name__ == '__main__':
    unittest.main()
