import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


PARSER = Path(__file__).resolve().parents[1]


class ProjectPaths(unittest.TestCase):
    def test_project_preserves_directory_names_and_repeated_suffixes(self):
        for jobs in (1, 2):
            for output in ('result', 'output.py cache'):
                with self.subTest(jobs=jobs, output=output), tempfile.TemporaryDirectory() as temp:
                    root = Path(temp)
                    src, dest = root / 'project', root / output
                    sources = {
                        'pkg.py/file.py': 'alpha',
                        'pkg.json/file.py': 'beta',
                        'demo.py.py': 'gamma',
                        'demo.json.py': 'delta',
                        'plain.py': 'epsilon',
                    }
                    for relative, name in sources.items():
                        file = src / relative
                        file.parent.mkdir(parents=True, exist_ok=True)
                        file.write_text(f'{name} = 1\n', encoding='utf-8')
                    env = os.environ.copy()
                    env['PYTHONPATH'] = os.pathsep.join(filter(None, [str(PARSER), env.get('PYTHONPATH')]))
                    proc = subprocess.run(
                        [sys.executable, str(PARSER / 'uast/builder.py'), '--rootDir', str(src),
                         '--output', str(dest), '-j', str(jobs)],
                        cwd=root, env=env, capture_output=True, timeout=60,
                    )
                    self.assertEqual(proc.returncode, 0, proc.stderr)
                    expected = {dest / Path(rel).with_suffix('.json'): name for rel, name in sources.items()}
                    self.assertEqual({p for p in root.rglob('*.json') if p.is_file()}, set(expected))
                    for file, name in expected.items():
                        tree = json.loads(file.read_text(encoding='utf-8'))
                        self.assertEqual(tree['type'], 'CompileUnit')
                        self.assertEqual(Path(tree['loc']['sourcefile']), src / file.relative_to(dest).with_suffix('.py'))
                        self.assertEqual(tree['body'][0]['left']['name'], name)


if __name__ == '__main__':
    unittest.main()