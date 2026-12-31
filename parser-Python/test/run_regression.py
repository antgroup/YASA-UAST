import argparse
import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from uast.builder import parse_single_file


SKIP_DIRS = {".venv", "vendor", "node_modules", "site-packages", "__pycache__"}
GOLDEN_ROOT = Path(__file__).resolve().parent / "golden"
CASES = [
    {
        "name": "types",
        "source": GOLDEN_ROOT / "types" / "source",
        "expected": GOLDEN_ROOT / "types" / "expected",
    },
]


def normalize(path: Path, root: Path):
    data = json.loads(path.read_text(encoding="utf-8"))
    rel_src = path.relative_to(root).with_suffix(".py").as_posix()

    def walk(node):
        if isinstance(node, dict):
            for key, value in list(node.items()):
                if key == "sourcefile" and isinstance(value, str):
                    node[key] = rel_src
                elif key == "decorators" and value is None:
                    node[key] = []
                else:
                    walk(value)
        elif isinstance(node, list):
            for item in node:
                walk(item)

    walk(data)
    return data


def collect_sources(root: Path):
    return sorted(
        path for path in root.rglob("*.py")
        if all(part not in SKIP_DIRS for part in path.relative_to(root).parts)
    )


def run_case(case, actual_root, updates):
    src_root = case["source"]
    expected_root = case["expected"]
    files = collect_sources(src_root)
    if not files:
        return [f"{case['name']}: no source files in {src_root}"]

    targets = {src.relative_to(src_root).with_suffix(".json") for src in files}
    failures = []
    for expected in sorted(expected_root.rglob("*.json")):
        rel = expected.relative_to(expected_root)
        if rel not in targets:
            failures.append(f"{case['name']}/{rel.as_posix()}: no matching source")

    for src in files:
        rel = src.relative_to(src_root)
        actual = (actual_root / rel).with_suffix(".json")
        expected = (expected_root / rel).with_suffix(".json")
        actual.parent.mkdir(parents=True, exist_ok=True)

        ok, err = parse_single_file(str(src), str(actual), verbose=True)
        if not ok:
            failures.append(f"{case['name']}/{rel.as_posix()}: {err}")
            continue
        result = normalize(actual, actual_root)
        if updates is not None:
            updates.append((expected, result))
        elif not expected.is_file():
            failures.append(f"{case['name']}/{rel.as_posix()}: missing expected json")
        else:
            try:
                baseline = normalize(expected, expected_root)
            except (ValueError, OSError) as exc:
                failures.append(f"{case['name']}/{rel.as_posix()}: invalid expected json: {exc}")
                continue
            if result != baseline:
                failures.append(f"{case['name']}/{rel.as_posix()}: output changed")
    return failures


def main(argv=None):
    parser = argparse.ArgumentParser(allow_abbrev=False)
    parser.add_argument("--update", action="store_true", help="write normalized expected JSON files")
    args = parser.parse_args(argv)
    failures = [] if CASES else ["no regression cases configured"]
    updates = [] if args.update else None
    with tempfile.TemporaryDirectory() as temp:
        for case in CASES:
            failures.extend(run_case(case, Path(temp) / case["name"], updates))

    if failures:
        print("python regression failed", file=sys.stderr)
        for item in failures[:20]:
            print(item, file=sys.stderr)
        return 1

    # Do not accept partial baselines if a later source failed to parse.
    if updates is not None:
        for path, result in updates:
            path.parent.mkdir(parents=True, exist_ok=True)
            with path.open("w", encoding="utf-8", newline="\n") as stream:
                json.dump(result, stream, ensure_ascii=False, indent=2)
                stream.write("\n")
        print(f"updated {len(updates)} expected files")
    else:
        print(f"python regression OK ({len(CASES)} {'case' if len(CASES) == 1 else 'cases'})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
