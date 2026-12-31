"""Call-site arguments in the serialized Python UAST."""

import ast
import json
import tempfile
import unittest
from pathlib import Path

from uast.builder import parse_single_file


class CallArgumentsTest(unittest.TestCase):
    def arguments(self, source):
        with tempfile.TemporaryDirectory() as directory:
            script = Path(directory) / "calls.py"
            output = script.with_suffix(".json")
            script.write_text(source, encoding="utf-8")
            ok, error = parse_single_file(str(script), str(output), verbose=True)
            self.assertTrue(ok, error)
            unit = json.loads(output.read_text(encoding="utf-8"))
        call = unit["body"][0]["expression"]
        self.assertEqual(call["type"], "CallExpression")
        return call["arguments"]

    def test_same_name_in_distinct_argument_forms(self):
        args = self.arguments("send(opts, *opts, key=opts, **opts)")
        self.assertEqual([a["type"] for a in args], [
            "Identifier", "DereferenceExpression", "VariableDeclaration", "SpreadElement",
        ])
        positional, star, keyword, mapping = args
        self.assertEqual(positional["name"], "opts")
        self.assertEqual(star["argument"]["name"], "opts")
        self.assertEqual(keyword["id"]["name"], "key")
        self.assertEqual(keyword["init"]["name"], "opts")
        self.assertEqual(mapping["argument"]["name"], "opts")

    def test_mapping_expansions_interleaved_with_keywords(self):
        args = self.arguments("send(**defaults, mode=choose(v), **overrides, tail=t)")
        self.assertEqual([a["type"] for a in args], [
            "SpreadElement", "VariableDeclaration", "SpreadElement", "VariableDeclaration",
        ])
        self.assertEqual(args[0]["argument"]["name"], "defaults")
        self.assertEqual(args[1]["id"]["name"], "mode")
        self.assertEqual(args[1]["init"]["callee"]["name"], "choose")
        self.assertEqual(args[1]["init"]["arguments"][0]["name"], "v")
        self.assertEqual(args[2]["argument"]["name"], "overrides")
        self.assertEqual(args[3]["id"]["name"], "tail")
        self.assertEqual(args[3]["init"]["name"], "t")

    def test_unpacking_spans_include_stars_but_value_spans_do_not(self):
        source = "send(\n    head, mode=choose(v),\n    *items, **settings\n)"
        call = ast.parse(source).body[0].value
        # Python groups starred positional arguments before keywords.
        expected = call.args + call.keywords
        actual = self.arguments(source)
        self.assertEqual(len(actual), len(expected))
        for node, original in zip(actual, expected):
            self.assert_span(node, original)
            if isinstance(original, (ast.Starred, ast.keyword)):
                field = "init" if node["type"] == "VariableDeclaration" else "argument"
                self.assert_span(node[field], original.value)

    def assert_span(self, node, original):
        loc = node["loc"]
        for key, line, column in (
            ("start", original.lineno, original.col_offset),
            ("end", original.end_lineno, original.end_col_offset),
        ):
            self.assertEqual(loc[key]["line"], line)
            self.assertEqual(loc[key]["column"], column + 1)


if __name__ == "__main__":
    unittest.main()
