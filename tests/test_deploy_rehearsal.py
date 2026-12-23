"""deploy_rehearsal refuses to deploy over sandbox commits that HEAD lacks, but takes a commit replayed on a newer main;
and everything the services import is in the set it deploys."""
import ast
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import deploy_rehearsal  # noqa: E402
import stamp_build  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
# What systemd and Docker start on the sandbox, and what an operator runs there (docs/DEPLOYMENT.md).
SERVICES = ('web/mini_app.py', 'web/main.py', 'bot.py', 'scripts/run_game_worker.py', 'scripts/register_night_case.py')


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


class RuntimeSet(unittest.TestCase):
    def imports(self, path):
        package = path.split('/')[:-1]
        for node in ast.walk(ast.parse((ROOT / path).read_text(encoding='utf-8'))):
            if isinstance(node, ast.Import):
                yield from (name.name for name in node.names)
            elif isinstance(node, ast.ImportFrom):
                base = package[:len(package) - node.level + 1] if node.level else []
                module = '.'.join([*base, *([node.module] if node.module else [])])
                yield module
                yield from (f'{module}.{name.name}' for name in node.names)

    def test_every_module_a_service_imports_is_deployed(self):
        tracked = set(subprocess.run(['git', 'ls-files', '*.py'], cwd=ROOT, check=True, capture_output=True, text=True).stdout.split())
        seen, todo = set(), list(SERVICES)
        while todo:
            path = todo.pop()
            if path in seen:
                continue
            seen.add(path)
            for module in self.imports(path):
                name = module.replace('.', '/')
                todo += [p for p in (f'{name}.py', f'{name}/__init__.py') if p in tracked]
        self.assertIn('infrastructure/night_ai_gateway.py', seen, 'the walk itself works')
        self.assertEqual(sorted(p for p in seen if not stamp_build.is_runtime(p)), [])

    def test_a_file_the_server_has_in_an_old_version_is_sent_and_a_hand_edit_stops_the_deploy(self):
        head = {'same.py': '1', 'old.py': '2', 'new.py': '3', 'hand.py': '4', 'taken.py': '5'}
        remote = {'same.py': '1', 'old.py': 'before', 'hand.py': 'nobody knows', 'taken.py': 'before'}
        late, edited = deploy_rehearsal.behind(remote, head, {'taken.py'}, known=lambda path, value: value == 'before')
        self.assertEqual((late, edited), (['new.py', 'old.py'], ['hand.py']))


if __name__ == '__main__':
    unittest.main()
