"""Payment links in Telegram Stars (Bot API createInvoiceLink, currency XTR).

The same link opens inside the Mini App (``Telegram.WebApp.openInvoice``) and from an ordinary browser, where it leads to
the Telegram application. The payment itself is taken and recorded by the bot (handlers/night_purchase_handlers.py).
"""
import logging

import httpx

log = logging.getLogger(__name__)
# The road to Telegram goes through a proxy: a new connection usually takes a second, now and then ten (measured 2026-12-30).
TIMEOUT = httpx.Timeout(12)
TRIES = 2


class TelegramStars:
    def __init__(self, token, *, client):
        self._token, self.client = token, client

    async def link(self, *, title, description, payload, stars):
        """A link that takes ``stars`` once, or None when Telegram cannot make it now."""
        body = {'title': title[:32], 'description': description[:255], 'payload': payload, 'provider_token': '',
                'currency': 'XTR', 'prices': [{'label': title[:32], 'amount': int(stars)}]}
        for attempt in range(TRIES):   # a link takes nothing by itself, so asking twice is safe
            try:
                response = await self.client.post(f'https://api.telegram.org/bot{self._token}/createInvoiceLink', json=body, timeout=TIMEOUT)
                answer = response.json()
                if answer.get('ok') is True and isinstance(answer.get('result'), str) and answer['result'].startswith('https://'):
                    return answer['result']
                log.warning('createInvoiceLink failed: %s %s', response.status_code, answer.get('description'))
                return None
            except httpx.TransportError as error:
                log.warning('createInvoiceLink failed, try %s of %s: %s', attempt + 1, TRIES, type(error).__name__)
            except (httpx.HTTPError, ValueError, TypeError, AttributeError) as error:
                log.warning('createInvoiceLink failed: %s', type(error).__name__)
                return None
        return None
