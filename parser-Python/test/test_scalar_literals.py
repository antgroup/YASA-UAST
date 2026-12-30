import ast
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from uast.builder import parse_single_file


class ScalarLiteralTests(unittest.TestCase):
    def parse(self, source):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'example.py'
            output = path.with_suffix('.json')
            path.write_text(source, encoding='utf-8')
            success, error = parse_single_file(str(path), str(output), verbose=True)
            self.assertTrue(success, error)
            return json.loads(output.read_text(encoding='utf-8'))['body']

    def assert_scalar(self, node, expected):
        kinds = {type(None): 'null', bool: 'boolean', int: 'number', float: 'number', str: 'string'}
        self.assertEqual(node['type'], 'Literal')
        self.assertIs(type(node['value']), type(expected))
        self.assertEqual(node['value'], expected)
        self.assertEqual(node['literalType'], kinds[type(expected)])

    def test_assignments(self):
        values = ['None', 'False', 'True', '0', '1', '0.0', '2.5e-3', '"None"', '"..."']
        source = ''.join(f'x = {value}\n' for value in values)
        body = self.parse(source)
        self.assertEqual(len(body), len(values))
        for stmt, assignment in zip(ast.parse(source).body, body):
            with self.subTest(line=stmt.lineno):
                literal = assignment['right']
                self.assert_scalar(literal, stmt.value.value)
                self.assertEqual(literal['loc']['start'], {'line': stmt.lineno, 'column': 5})

    def test_explicit_none_is_distinct_from_missing_values_and_ellipsis(self):
        fn, placeholder = self.parse('def f(x, y=None):\n    return None\n    return\nx = ...\n')
        required, optional = fn['parameters']
        self.assertIsNone(required['init'])
        self.assert_scalar(optional['init'], None)
        explicit, bare = fn['body']['body']
        self.assert_scalar(explicit['argument'], None)
        self.assertEqual(bare['argument']['type'], 'Noop')
        self.assertEqual(placeholder['right']['value'], '...')

    @unittest.skipUnless(hasattr(ast, 'MatchSingleton'), 'requires Python 3.10')
    def test_singleton_patterns(self):
        source = '''match x:
    case True: pass
    case False: pass
    case None: pass
'''
        cases = self.parse(source)[0]['cases']
        self.assertEqual(len(cases), 3)
        for case, expected in zip(cases, (True, False, None)):
            with self.subTest(value=expected):
                self.assert_scalar(case['test'], expected)


if __name__ == '__main__':
    unittest.main()
