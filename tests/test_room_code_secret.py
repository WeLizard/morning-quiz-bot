"""The bot hashes an invite code as the Mini App does: /delo in a group finds a code issued in the app.

Found live on the sandbox (2026-12-10): the app keyed codes with MQB_ROOM_CODE_SECRET, the bot had no key and
answered «Код не подходит» to a code three guests had just joined with.
"""
import os
import sys
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / 'scripts'))

from application import room_limits  # noqa: E402

APP_TOKEN = '123456:' + 'A' * 35
SECRET = 's' * 40


class BotHashesCodesAsTheApp(unittest.TestCase):
    def setUp(self):
        self.saved = room_limits._fallback_secret
        self.addCleanup(setattr, room_limits, '_fallback_secret', self.saved)

    def app_and_bot_hash(self, env, bot_token):
        import bot
        with mock.patch.dict(os.environ, env, clear=False):
            for key in {'MQB_ROOM_CODE_SECRET', 'MINI_APP_BOT_TOKEN'} - set(env):
                os.environ.pop(key, None)
            room_limits.configure_code_secret(APP_TOKEN)  # web/mini_app.py: settings.bot_token
            app = room_limits.short_code_hash('5WD9EZ7N')
            room_limits.configure_code_secret('')
            bot.configure_room_code_secret(bot_token)
            return app, room_limits.short_code_hash('5WD9EZ7N')

    def test_the_shared_secret_wins_over_any_token(self):
        app, bot = self.app_and_bot_hash({'MQB_ROOM_CODE_SECRET': SECRET}, '999:' + 'B' * 35)
        self.assertEqual(app, bot)

    def test_without_the_secret_the_bot_keys_with_the_app_token(self):
        app, bot = self.app_and_bot_hash({'MINI_APP_BOT_TOKEN': APP_TOKEN}, '999:' + 'B' * 35)
        self.assertEqual(app, bot)
        app, bot = self.app_and_bot_hash({}, APP_TOKEN)
        self.assertEqual(app, bot)

    def test_the_sandbox_bot_deploy_carries_the_app_secret(self):
        import deploy_rehearsal_bot
        self.assertIn('MQB_ROOM_CODE_SECRET', deploy_rehearsal_bot.SHARED_ENV)
        self.assertIn('/etc/mqb/mini-app.env', deploy_rehearsal_bot.REMOTE)
        self.assertIn('shared=$6', deploy_rehearsal_bot.REMOTE)


if __name__ == '__main__':
    unittest.main()
