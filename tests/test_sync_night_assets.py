"""scripts/sync_night_assets.py: which art files go to the sandbox and how they are packed."""
import io
import sys
import tarfile
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))

import sync_night_assets as sync  # noqa: E402


class SyncNightAssets(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(prefix='nc-sync-')
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name) / 'night'
        (self.root / 'packs' / 'abc' / 'assets').mkdir(parents=True)
        (self.root / 'packs' / 'abc' / 'assets' / 'item.webp').write_bytes(b'item')
        (self.root / 'pack.json').write_text('{}', encoding='utf-8')
        (self.root / 'Thumbs.db').write_bytes(b'junk')

    def test_new_changed_and_sandbox_only_files(self):
        local = sync.local_sums(self.root)
        self.assertEqual(set(local), {'packs/abc/assets/item.webp', 'pack.json'})  # junk is not art
        remote = {'pack.json': 'old', 'packs/old/assets/x.webp': 'x', 'Thumbs.db': 'j'}
        new, changed, extra = sync.diff(local, remote)
        self.assertEqual(new, ['packs/abc/assets/item.webp'])
        self.assertEqual(changed, ['pack.json'])
        self.assertEqual(extra, ['packs/old/assets/x.webp'])  # listed, never deleted
        self.assertEqual(sync.diff(local, dict(local)), ([], [], []))

    def test_the_archive_lands_under_the_app_folder_with_plain_rights(self):
        data = sync.payload(self.root, ['packs/abc/assets/item.webp'])
        with tarfile.open(fileobj=io.BytesIO(data)) as tar:
            member = tar.getmember('web/mini_client/night/packs/abc/assets/item.webp')
            self.assertEqual((member.mode, member.uid, member.uname), (0o644, 0, ''))
            self.assertEqual(tar.extractfile(member).read(), b'item')


if __name__ == '__main__':
    unittest.main()
