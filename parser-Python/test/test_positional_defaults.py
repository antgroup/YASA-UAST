import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from uast.builder import parse_single_file


class PositionalDefaultsTests(unittest.TestCase):
    def parse(self, source):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'example.py'
            output = path.with_suffix('.json')
            path.write_text(source, encoding='utf-8')
            success, error = parse_single_file(str(path), str(output), verbose=True)
            self.assertTrue(success, error)
            return json.loads(output.read_text(encoding='utf-8'))['body'][0]

    def test_defaults_across_slash(self):
        source = 'def f(x, y: int=10, /, z=20, *args, flag=30, **kw): pass'
        params = self.parse(source)['parameters']
        self.assertEqual([p['id']['name'] for p in params], ['x', 'y', 'z', 'args', 'flag', 'kw'])
        self.assertEqual([p['_meta']['parameterKind'] for p in params], [
            'positional_only', 'positional_only', 'positional_or_keyword',
            'vararg', 'keyword_only', 'varkw',
        ])
        self.assertEqual([(p['init'] or {}).get('value') for p in params],
                         [None, 10, 20, None, 30, None])
        for param, text in zip(params, ['x', 'y: int=10', 'z=20']):
            loc = param['loc']
            self.assertEqual(source[loc['start']['column'] - 1:loc['end']['column'] - 1], text)

    def test_lambda_with_only_positional_only_parameters(self):
        params = self.parse('f = lambda x, y=42, /: y')['right']['parameters']
        self.assertIsNone(params[0]['init'])
        self.assertIsNotNone(params[1]['init'])
        self.assertEqual(params[1]['init']['value'], 42)

    def test_self_is_skipped_after_aligning_defaults(self):
        cls = self.parse('class C:\n    def f(self, x=1, /, y=2): pass')
        params = cls['body'][0]['parameters']
        self.assertEqual([p['id']['name'] for p in params], ['x', 'y'])
        self.assertEqual([p['init']['value'] for p in params], [1, 2])

    def test_defaults_after_slash_only(self):
        params = self.parse('def f(x, /, y, z=3): pass')['parameters']
        self.assertIsNone(params[0]['init'])
        self.assertIsNone(params[1]['init'])
        self.assertEqual(params[2]['init']['value'], 3)


if __name__ == '__main__':
    unittest.main()
