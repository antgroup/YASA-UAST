import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from uast.builder import parse_single_file


class TupleAssignmentTests(unittest.TestCase):
    def parse(self, source):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'example.py'
            output = path.with_suffix('.json')
            path.write_text(source, encoding='utf-8')
            success, error = parse_single_file(str(path), str(output), verbose=True)
            self.assertTrue(success, error)
            stmt, = json.loads(output.read_text(encoding='utf-8'))['body']
            return stmt

    def test_starred_target_preserves_calls_and_positions(self):
        source = 'head, *tail = first(), second(), third()'
        stmt = self.parse(source)
        self.assertEqual(stmt['type'], 'AssignmentExpression')
        self.assertEqual(stmt['left']['type'], 'TupleExpression')
        head, tail = stmt['left']['elements']
        self.assertEqual(head['name'], 'head')
        self.assertEqual(tail['type'], 'DereferenceExpression')
        self.assertEqual(tail['argument']['name'], 'tail')
        self.assertEqual(stmt['right']['type'], 'TupleExpression')
        calls = stmt['right']['elements']
        self.assertEqual([call['callee']['name'] for call in calls], ['first', 'second', 'third'])
        self.assertEqual(stmt['loc']['end']['column'], len(source) + 1)

    def test_equal_lengths_do_not_imply_pairwise_assignment(self):
        for source, side in [('a, *b = x, y', 'left'), ('a, b = x, *items', 'right')]:
            with self.subTest(source=source):
                stmt = self.parse(source)
                self.assertEqual(stmt['type'], 'AssignmentExpression')
                self.assertEqual(stmt[side]['elements'][1]['type'], 'DereferenceExpression')

    def test_chained_assignment_keeps_all_targets(self):
        stmt = self.parse('saved = head, *tail = x, y, z')
        self.assertEqual(stmt['type'], 'Sequence')
        saved, unpack = stmt['expressions']
        self.assertEqual(saved['left']['name'], 'saved')
        self.assertEqual(unpack['left']['elements'][0]['name'], 'head')
        self.assertEqual(unpack['loc']['start']['column'], 9)

    def test_empty_and_mismatched_tuples_keep_the_assignment(self):
        for source in ('() = ()', 'a, b = load(),'):
            with self.subTest(source=source):
                self.assertEqual(self.parse(source)['type'], 'AssignmentExpression')

    def test_fixed_pairs_keep_existing_output(self):
        stmt = self.parse('a, b = x, y')
        self.assertEqual(stmt['type'], 'Sequence')
        pairs = [(item['left']['name'], item['right']['name']) for item in stmt['expressions']]
        self.assertEqual(pairs, [('a', 'x'), ('b', 'y')])


if __name__ == '__main__':
    unittest.main()
