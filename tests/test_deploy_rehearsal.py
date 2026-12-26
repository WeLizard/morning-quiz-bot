"""deploy_rehearsal refuses to deploy over sandbox commits that HEAD lacks, but takes a commit replayed on a newer main;
and everything the services import is in the set it deploys."""
import ast
import io
import json
import subprocess
import sys
import tarfile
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


class ClientOnly(unittest.TestCase):
    @staticmethod
    def archive(files):
        data = io.BytesIO()
        with tarfile.open(fileobj=data, mode='w:gz') as archive:
            for name, body in files.items():
                member = tarfile.TarInfo(name)
                member.size = len(body)
                archive.addfile(member, io.BytesIO(body))
        return data.getvalue()

    def test_only_client_updates_with_html_last(self):
        js, css, html = ('web/mini_client/' + f for f in ('app.js', 'styles.css', 'index.html'))
        self.assertEqual(deploy_rehearsal.client_plan([html, js, css], [], []), [js, css, html])
        for copy, delete, late in [([js], [css], []), ([js], [], ['web/mini_app.py']),
                                   (['web/mini_app.py'], [], []), (['web/mini_client/../other.js'], [], [])]:
            with self.assertRaises(SystemExit):
                deploy_rehearsal.client_plan(copy, delete, late)

    def test_client_install_validates_all_files_before_replacing_any(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            client = root / 'web/mini_client'
            client.mkdir(parents=True)
            names = ['web/mini_client/app.js', 'web/mini_client/index.html']
            new = {name: name.encode() for name in names}
            payload = self.archive(new)
            expected = {name: stamp_build.digest(b'old') for name in names}
            command = [sys.executable, '-B', '-c', deploy_rehearsal.CLIENT_INSTALL, json.dumps(expected)]
            (root / names[0]).write_bytes(b'old')
            (root / names[1]).write_bytes(b'edited')
            result = subprocess.run(command, cwd=root, input=payload, capture_output=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn(b'changed since baseline', result.stderr)
            self.assertEqual((root / names[0]).read_bytes(), b'old')
            self.assertEqual((root / names[1]).read_bytes(), b'edited')
            (root / names[1]).write_bytes(b'old')
            subprocess.run(command, cwd=root, input=payload, check=True)
            self.assertEqual(len(list(client.iterdir())), 2)
            for name in names:
                self.assertEqual((root / name).read_bytes(), new[name])

            # At the cache barrier HTML is old, scripts are still new. No real wait in the test.
            stamp = root / 'build_info.json'
            stamp.write_bytes(b'{"commit":"unrelated"}')
            old = {name: b'old' for name in names}
            old['build_info.json'] = b'{"commit":"base"}'
            probe = """import time
def check_order(seconds):
    assert seconds >= 60
    assert Path('web/mini_client/index.html').read_bytes() == b'old'
    assert Path('web/mini_client/app.js').read_bytes() != b'old'
    Path('waited').touch()
time.sleep = check_order
"""
            restore = [sys.executable, '-B', '-c', probe + deploy_rehearsal.CLIENT_INSTALL,
                       json.dumps({k: stamp_build.digest(v) for k, v in new.items()}), 'base', 'candidate']
            result = subprocess.run(restore, cwd=root, input=self.archive(old), capture_output=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn(b'Another version', result.stderr)
            for html in (new[names[1]], b'old'):  # normal rollback, then retry after an interrupted wait
                stamp.write_bytes(b'{"commit":"candidate"}')
                (root / names[0]).write_bytes(new[names[0]])
                (root / names[1]).write_bytes(html)
                subprocess.run(restore, cwd=root, input=self.archive(old), check=True)
                (root / 'waited').unlink()
                self.assertEqual({name: (root / name).read_bytes() for name in old}, old)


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
