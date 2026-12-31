"""Exercise the public CLI in a fresh interpreter, including its worker pool."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


class CLIStatusTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.src = self.root / "source files"
        self.src.mkdir()
        self.good = self.src / "good.py"
        self.good.write_text("answer = 42\n", encoding="utf-8")
        self.out = self.root / "out"

    def cli(self, source, *args):
        return subprocess.run(
            [sys.executable, "-m", "uast.builder", "--rootDir", str(source),
             "--output", str(self.out), *args],
            cwd=Path(__file__).resolve().parents[1], capture_output=True, text=True,
        )

    def test_single_file(self):
        result = self.cli(self.good, "--singleFileParse")
        self.assertEqual(result.returncode, 0, result)
        self.assertEqual(json.loads(self.out.read_text())["type"], "CompileUnit")
        self.good.write_text("def broken(\n", encoding="utf-8")
        result = self.cli(self.good, "--singleFileParse=True", "-v")
        self.assertEqual(result.returncode, 1, result)
        self.assertIn("Syntax error", result.stdout)

    def test_missing_input_and_unwritable_output(self):
        self.assertEqual(self.cli(self.root / "missing").returncode, 1)
        self.out.mkdir()
        self.assertEqual(self.cli(self.good, "--singleFileParse").returncode, 1)

    def test_project_finishes_other_files_before_failing(self):
        result = self.cli(self.src, "-j", "1")
        self.assertEqual(result.returncode, 0, result)
        output = self.out / "good.json"
        output.unlink()
        (self.src / "broken.py").write_text("def broken(\n", encoding="utf-8")
        result = self.cli(self.src, "-j", "2")
        self.assertEqual(result.returncode, 1, result)
        self.assertIn("Success: 1, Failed: 1", result.stdout)
        self.assertEqual(json.loads(output.read_text())["type"], "CompileUnit")

    def test_empty_project_is_a_successful_no_op(self):
        self.good.unlink()
        self.assertEqual(self.cli(self.src).returncode, 0)


if __name__ == "__main__":
    unittest.main()
