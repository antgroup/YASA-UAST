"""Compare the CLI preview with real project outputs in a temporary tree."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


class ProjectSelectionTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.project = Path(temp.name) / "my project"
        self.out = Path(temp.name) / "out"
        for name in [
            "main.py", "pkg/generated/ignored.py", "generated/top.py",
            "build files/ignored.py", "pkg/generated_old/kept.py", "说明.py",
            ".venv/ignored.py", "pkg/vendor/a.py", "pkg/node_modules/b.py",
            "site-packages/c.py", "readme.txt",
        ]:
            file = self.project / name
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text("x = 1\n", encoding="utf-8")

    def cli(self, *args, expected=0):
        result = subprocess.run(
            [sys.executable, "-m", "uast.builder", "--rootDir", str(self.project), *args],
            cwd=Path(__file__).resolve().parents[1], capture_output=True, text=True,
        )
        self.assertEqual(result.returncode, expected, result)
        return result.stdout

    def test_preview_matches_parallel_output(self):
        options = ["--exclude-dir", "generated", "--exclude-dir", "build files"]
        preview = json.loads(self.cli("--list-files", *options))
        self.assertEqual(preview, ["main.py", "pkg/generated_old/kept.py", "说明.py"])
        self.assertFalse(self.out.exists())
        self.cli("--output", str(self.out), "-j", "2", *options)
        actual = sorted(p.relative_to(self.out).with_suffix(".py").as_posix()
                        for p in self.out.rglob("*.json"))
        self.assertEqual(actual, preview)

    def test_default_and_empty_selection_do_not_write(self):
        files = json.loads(self.cli("--list-files", "--output", str(self.out), "-v"))
        self.assertEqual(len(files), 6)
        self.assertIn("pkg/generated/ignored.py", files)
        self.assertFalse(self.out.exists())
        self.project = self.project / "pkg"
        self.assertEqual(json.loads(self.cli("--list-files", "--exclude-dir", "generated",
                                            "--exclude-dir", "generated_old")), [])

    def test_reject_invalid_requests(self):
        for args in [("--singleFileParse", "--list-files"), ("--exclude-dir", "a/b"),
                     ("--exclude-dir", ".."), ("--exclude-dir", "")]:
            with self.subTest(args=args):
                self.cli(*args, expected=2)
        self.project = self.project / "missing"
        self.cli("--list-files", expected=2)


if __name__ == "__main__":
    unittest.main()
