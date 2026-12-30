"""Payment links in Telegram Stars (Bot API createInvoiceLink, currency XTR).

The same link opens inside the Mini App (``Telegram.WebApp.openInvoice``) and from an ordinary browser, where it leads to
the Telegram application. The payment itself is taken and recorded by the bot (handlers/night_purchase_handlers.py).
"""
import logging

import httpx

log = logging.getLogger(__name__)


class TelegramStars:
    def __init__(self, token, *, client):
        self._token, self.client = token, client

    async def link(self, *, title, description, payload, stars):
        """A link that takes ``stars`` once, or None when Telegram cannot make it now."""
        body = {'title': title[:32], 'description': description[:255], 'payload': payload, 'provider_token': '',
                'currency': 'XTR', 'prices': [{'label': title[:32], 'amount': int(stars)}]}
        try:
            response = await self.client.post(f'https://api.telegram.org/bot{self._token}/createInvoiceLink', json=body)
            answer = response.json()
            if answer.get('ok') is True and isinstance(answer.get('result'), str) and answer['result'].startswith('https://'):
                return answer['result']
            log.warning('createInvoiceLink failed: %s %s', response.status_code, answer.get('description'))
        except (httpx.HTTPError, ValueError, TypeError, AttributeError) as error:
            log.warning('createInvoiceLink failed: %s', type(error).__name__)
        return None
