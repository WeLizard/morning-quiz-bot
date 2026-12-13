"""deploy_rehearsal refuses to deploy over sandbox commits that HEAD lacks, but takes a commit replayed on a newer main."""
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import deploy_rehearsal  # noqa: E402


def git(cwd, *args):
    return subprocess.run(['git', '-c', 'user.name=t', '-c', 'user.email=t@t', *args], cwd=cwd, check=True,
                          capture_output=True, text=True).stdout.strip()


class Contained(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.repo = Path(self.tmp.name)
        git(self.repo, 'init', '-q', '-b', 'main')
        self.commit('a.txt', 'one')

    def commit(self, name, text):
        (self.repo / name).write_text(text, encoding='utf-8')
        git(self.repo, 'add', name)
        git(self.repo, 'commit', '-q', '-m', name + text)
        return git(self.repo, 'rev-parse', 'HEAD')

    def test_an_ancestor_and_a_replayed_commit_pass_a_foreign_one_does_not(self):
        root = git(self.repo, 'rev-parse', 'HEAD')
        mine = self.commit('mine.txt', 'x')                      # deployed to the sandbox, then the push was refused
        self.assertTrue(deploy_rehearsal.contained(root, self.repo))
        git(self.repo, 'checkout', '-q', '--detach', root)
        self.commit('other.txt', 'y')                            # someone else's commit on main
        git(self.repo, 'cherry-pick', mine)                      # mine replayed on top of it
        self.assertTrue(deploy_rehearsal.contained(mine, self.repo))
        git(self.repo, 'checkout', '-q', '--detach', root)
        lost = self.commit('lost.txt', 'z')                      # a sandbox commit that HEAD never got
        git(self.repo, 'checkout', '-q', '--detach', root)
        self.commit('other2.txt', 'w')
        self.assertFalse(deploy_rehearsal.contained(lost, self.repo))


if __name__ == '__main__':
    unittest.main()
