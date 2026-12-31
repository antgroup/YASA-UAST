import json
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
from pathlib import Path
from unittest.mock import patch

import run_regression as runner


class RegressionRunnerTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        self.source = root / "source"
        self.expected = root / "expected"
        self.source.mkdir()
        self.case = {"name": "sample", "source": self.source, "expected": self.expected}

    def run_cli(self, *args):
        output = StringIO()
        with patch.object(runner, "CASES", [self.case]), redirect_stdout(output), redirect_stderr(output):
            return runner.main(list(args)), output.getvalue()

    def test_explicit_update_and_read_only_comparison(self):
        source = self.source / "sub" / "value.py"
        source.parent.mkdir()
        source.write_text("value = 42\n", encoding="utf-8")
        self.assertEqual(self.run_cli()[0], 1)
        self.assertFalse(self.expected.exists())
        self.assertEqual(self.run_cli("--update")[0], 0)
        expected = self.expected / "sub" / "value.json"
        original = expected.read_bytes()
        self.assertEqual(json.loads(original)["loc"]["sourcefile"], "sub/value.py")
        self.assertEqual(self.run_cli()[0], 0)

        source.write_text("value = 43\n", encoding="utf-8")
        status, output = self.run_cli()
        self.assertEqual(status, 1)
        self.assertIn("sub/value.py", output)
        self.assertEqual(expected.read_bytes(), original)

    def test_reject_empty_and_orphaned_fixtures(self):
        self.assertEqual(self.run_cli()[0], 1)
        self.assertEqual(self.run_cli("--update")[0], 1)
        (self.source / "a.py").write_text("a = 1\n", encoding="utf-8")
        self.expected.mkdir()
        orphan = self.expected / "b.json"
        orphan.write_text("{}", encoding="utf-8")
        self.assertIn("b.json", self.run_cli()[1])
        self.assertEqual(self.run_cli("--update")[0], 1)
        self.assertTrue(orphan.exists())

    def test_number_cannot_replace_boolean_in_baseline(self):
        (self.source / "a.py").write_text("a = 1\n", encoding="utf-8")
        self.assertEqual(self.run_cli("--update")[0], 0)
        expected = self.expected / "a.json"
        data = json.loads(expected.read_bytes())
        self.assertIs(data["_meta"]["isAsync"], False)
        data["_meta"]["isAsync"] = 0
        edited = json.dumps(data).encode()
        expected.write_bytes(edited)
        status, output = self.run_cli()
        self.assertEqual(status, 1)
        self.assertIn("a.py: output changed at /_meta/isAsync", output)
        self.assertEqual(expected.read_bytes(), edited)

    def test_json_pointer_and_comparison_rules(self):
        self.assertIsNone(runner.first_difference({"b": 2, "a": 1}, {"a": 1.0, "b": 2}))
        self.assertEqual(runner.first_difference([{"a/b~": True}], [{"a/b~": 1}]), "/0/a~1b~0")
        self.assertEqual(runner.first_difference({}, {"new": None}), "/new")
        self.assertEqual(runner.first_difference([0], [0, 1]), "/1")

    def test_parse_error_does_not_accept_other_changes(self):
        (self.source / "a.py").write_text("a = 1\n", encoding="utf-8")
        (self.source / "b.py").write_text("b = (\n", encoding="utf-8")
        self.assertEqual(self.run_cli("--update")[0], 1)
        self.assertFalse(self.expected.exists())
