"""Check the serialized control flow of Python comprehensions."""
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from uast.builder import parse_single_file


class ComprehensionTest(unittest.TestCase):
    def parse(self, expression):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / 'example.py'
            output = source.with_suffix('.json')
            source.write_text('result = ' + expression, encoding='utf-8')
            success, error = parse_single_file(str(source), str(output))
            self.assertTrue(success, error)
            return json.loads(output.read_text(encoding='utf-8'))['body'][0]['right']

    def check_path(self, sequence, expected):
        self.assertEqual(sequence['type'], 'Sequence')
        declaration, current, result = sequence['expressions']
        self.assertEqual(declaration['type'], 'VariableDeclaration')
        self.assertEqual(declaration['id']['name'], result['name'])
        for clause in expected:
            if clause[0] == 'for':
                self.assertEqual(current['type'], 'RangeStatement')
                self.assertEqual(current['value']['name'], clause[1])
                self.assertEqual(current['right']['name'], clause[2])
                block = current['body']
            else:
                self.assertEqual(current['type'], 'IfStatement')
                self.assertEqual(current['test']['callee']['name'], clause[1])
                block = current['consequent']
            self.assertIsInstance(block, dict)
            self.assertEqual(block['type'], 'ScopedStatement')
            current, = block['body']
        self.assertEqual(current['type'], 'BinaryExpression')
        self.assertEqual(current['operator'], 'push')
        self.assertEqual(current['left']['name'], result['name'])
        return current['right']

    def test_dependent_loops_and_filters(self):
        clauses = 'for row in rows if ready(row) if valid(row) for item in row if keep(item)'
        for template in ('[emit(item) %s]', '{emit(item) %s}', '(emit(item) %s)', '{item: emit(item) %s}'):
            with self.subTest(template=template):
                sequence = self.parse(template % clauses)
                value = self.check_path(sequence, [
                    ('for', 'row', 'rows'), ('if', 'ready'), ('if', 'valid'),
                    ('for', 'item', 'row'), ('if', 'keep'),
                ])
                if template.startswith('{item:'):
                    self.assertEqual(value['type'], 'ObjectExpression')
                    prop, = value['properties']
                    self.assertEqual(prop['key']['name'], 'item')
                    value = prop['value']
                self.assertEqual(value['callee']['name'], 'emit')
                self.assertEqual(value['arguments'][0]['name'], 'item')

    def test_multiline_clause_extents(self):
        expression = """[item
                for item in very_long_collection_name
        if ok(item)
        for other in item
          if other]"""
        sequence = self.parse(expression)
        outer = sequence['expressions'][1]
        guard, = outer['body']['body']
        inner, = guard['consequent']['body']
        for loop, start, end in [(outer, (2, 21), (3, 20)), (inner, (4, 13), (5, 19))]:
            with self.subTest(line=start[0]):
                self.assertEqual(loop['loc']['start'], {'line': start[0], 'column': start[1]})
                self.assertEqual(loop['loc']['end'], {'line': end[0], 'column': end[1]})
                self.assertEqual(loop['body']['loc'], loop['loc'])

    def test_single_filter_uses_an_instruction(self):
        sequence = self.parse('[x for x in xs if keep(x)]')
        value = self.check_path(sequence, [('for', 'x', 'xs'), ('if', 'keep')])
        self.assertEqual(value['name'], 'x')

    def test_nested_result_keeps_separate_temporaries(self):
        outer = self.parse('[[x for x in row] for row in rows]')
        inner = self.check_path(outer, [('for', 'row', 'rows')])
        value = self.check_path(inner, [('for', 'x', 'row')])
        self.assertEqual(value['name'], 'x')
        self.assertNotEqual(inner['expressions'][-1]['name'], outer['expressions'][-1]['name'])


if __name__ == '__main__':
    unittest.main()
