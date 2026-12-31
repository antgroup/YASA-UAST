import ast
import json
import unittest

from uast.visitor import UASTTransformer


class MatchGuardTest(unittest.TestCase):
    def parse_cases(self, source):
        tree = ast.parse(source, filename="guards.py")
        tree.sourcefile = "guards.py"
        expected = tree.body[0].cases
        switch, = UASTTransformer().visit(tree)
        result = json.loads(switch.to_json())
        self.assertEqual(result["type"], "SwitchStatement")
        self.assertEqual(len(result["cases"]), len(expected))
        for case, clause in zip(expected, result["cases"]):
            self.assertEqual(clause["type"], "CaseClause")
            if case.guard is None:
                self.assertNotIn("guard", clause["_meta"])
                continue
            self.assertIn("guard", clause["_meta"])
            for node, expression in ((case.pattern, clause["test"]), (case.guard, clause["_meta"]["guard"])):
                self.assertEqual(expression["loc"], {
                    "sourcefile": tree.sourcefile,
                    "start": {"line": node.lineno, "column": node.col_offset + 1},
                    "end": {"line": node.end_lineno, "column": node.end_col_offset + 1},
                })
        return result["cases"]

    def test_capture_and_guard_keep_separate_expressions(self):
        capture, fallback = self.parse_cases(
            "match slots:\n"
            "    case iterable if not hasattr(iterable, '__next__'):\n"
            "        consume(iterable)\n"
            "    case _:\n"
            "        skip()\n"
        )
        self.assertEqual(capture["test"]["name"], "iterable")
        guard = capture["_meta"]["guard"]
        self.assertEqual((guard["type"], guard["operator"]), ("UnaryExpression", "!"))
        call = guard["argument"]
        self.assertEqual(call["callee"]["name"], "hasattr")
        self.assertEqual(call["arguments"][0]["name"], "iterable")
        self.assertEqual(call["arguments"][1]["value"], "__next__")
        for clause, name in ((capture, "consume"), (fallback, "skip")):
            statement, = clause["body"]["body"]
            self.assertEqual(statement["expression"]["callee"]["name"], name)

    def test_literal_or_and_wildcard_patterns_with_guards(self):
        zero, choices, wildcard = self.parse_cases(
            "match value:\n"
            "    case 0 if enabled(): pass\n"
            "    case 1 | 2 if (\n"
            "        allowed(value)\n"
            "        and ready()\n"
            "    ): pass\n"
            "    case _ if retry(): pass\n"
        )
        self.assertEqual((zero["test"]["type"], zero["test"]["value"]), ("Literal", 0))
        self.assertEqual(zero["_meta"]["guard"]["callee"]["name"], "enabled")
        self.assertEqual(choices["test"]["operator"], "||")
        guard = choices["_meta"]["guard"]
        self.assertEqual(guard["operator"], "&&")
        self.assertEqual(guard["left"]["callee"]["name"], "allowed")
        self.assertEqual(guard["right"]["callee"]["name"], "ready")
        self.assertEqual(wildcard["_meta"]["guard"]["callee"]["name"], "retry")

    def test_unguarded_cases_omit_guard_on_every_node(self):
        cases = self.parse_cases("match x:\n    case 0: pass\n    case _: pass\n")
        self.assertNotIn('"guard":', json.dumps(cases))


if __name__ == "__main__":
    unittest.main()
