import ast
import codecs
import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from uast.builder import parse_single_file


class SourceEncodingTest(unittest.TestCase):
    def test_literal_matches_python_source_decoding(self):
        cases = {
            'default': 'x = "雪"'.encode(),
            'bom': codecs.BOM_UTF8 + 'x = "雪"'.encode(),
            'cookie': b'#!/usr/bin/python\r\n# coding: latin-1\r\nx = "caf\xe9"',
            'ambiguous': b'# coding: latin-1\nx = "\xc3\xa9"',
            'gbk': '# coding: gbk\nx = "中文"'.encode('gbk'),
        }
        with tempfile.TemporaryDirectory() as tmp:
            for name, raw in cases.items():
                with self.subTest(name=name):
                    source = Path(tmp) / (name + '.py')
                    output = source.with_suffix('.json')
                    source.write_bytes(raw)
                    expected = ast.parse(raw).body[0].value
                    ok, error = parse_single_file(str(source), str(output), verbose=True)
                    self.assertTrue(ok, error)
                    tree = json.loads(output.read_text(encoding='utf-8'))
                    literal = tree['body'][0]['right']
                    self.assertEqual(literal['value'], expected.value)
                    self.assertEqual(literal['loc']['start']['line'], expected.lineno)
                    self.assertEqual(tree['loc']['sourcefile'], str(source))

    def test_invalid_encoding_is_not_silently_ignored(self):
        for raw in (b'# coding: unknown-encoding\nx = 1', codecs.BOM_UTF8 + b'# coding: latin-1\nx = 1'):
            with self.subTest(raw=raw), tempfile.TemporaryDirectory() as tmp:
                source = Path(tmp) / 'bad.py'
                output = source.with_suffix('.json')
                source.write_bytes(raw)
                with self.assertRaises(SyntaxError):
                    ast.parse(raw)
                ok, error = parse_single_file(str(source), str(output), verbose=True)
                self.assertFalse(ok)
                self.assertTrue(error)
                self.assertEqual(output.read_text(encoding='utf-8'), error)


if __name__ == '__main__':
    unittest.main()