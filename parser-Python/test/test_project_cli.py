"""Exercise the Python parser CLI with a real project and worker processes."""

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


PARSER_ROOT = Path(__file__).resolve().parents[1]


class ProjectCliTest(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory(prefix="uast cli ")
        self.addCleanup(work.cleanup)
        self.work = Path(work.name)
        self.source = self.work / "sample project"

    def write(self, relative, source):
        path = self.source / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(source, encoding="utf-8")
        return path

    def parse(self, source, output, *options):
        result = subprocess.run(
            [sys.executable, "-B", "-m", "uast.builder", "--rootDir", str(source),
             "--output", str(output), *options],
            cwd=PARSER_ROOT, capture_output=True, timeout=60,
        )
        self.assertEqual(result.returncode, 0, (result.stdout, result.stderr))

    def read(self, path):
        unit = json.loads(path.read_text(encoding="utf-8"))
        self.assertEqual(unit["type"], "CompileUnit")
        self.assertEqual(unit["language"], "python")
        return unit

    def test_worker_count_preserves_relative_paths_and_declarations(self):
        names = {
            "main.py": "run",
            "first/item.py": "first",
            "second/item.py": "second",
            "second/notes v2/例子.py": "example",
        }
        for filename, name in names.items():
            self.write(filename, f"def {name}(x):\n    return x\n")
        self.write("second/readme.txt", "ordinary project documentation")
        for ignored in (".venv", "vendor", "node_modules", "site-packages"):
            self.write(f"first/{ignored}/ignored.py", "pass\n")

        trees = []
        for workers in ("1", "2"):
            output = self.work / f"output {workers}"
            self.parse(self.source, output, "--parallel", workers)
            actual = {p.relative_to(output) for p in output.rglob("*") if p.is_file()}
            self.assertEqual(actual, {Path(p).with_suffix(".json") for p in names})
            tree = {}
            for filename, name in names.items():
                unit = self.read((output / filename).with_suffix(".json"))
                declaration, = unit["body"]
                self.assertEqual(declaration["type"], "FunctionDefinition")
                self.assertEqual(declaration["id"]["name"], name)
                self.assertEqual(Path(declaration["loc"]["sourcefile"]), self.source / filename)
                tree[filename] = unit
            trees.append(tree)
        self.assertEqual(trees[0], trees[1])

    def test_single_file_and_project_agree_for_the_same_source(self):
        source = self.write("lib/data.py", "def label():\n    return 'café'\n")
        project = self.work / "project output"
        single = self.work / "single.json"
        self.parse(self.source, project)
        self.parse(source, single, "--singleFileParse")
        self.assertEqual(self.read(single), self.read(project / "lib/data.json"))


if __name__ == "__main__":
    unittest.main()
