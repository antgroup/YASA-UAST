"""Verify project worker selection without starting a large pool in CI."""
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from uast import builder


class WorkerLimitTest(unittest.TestCase):
    def test_project_limits(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / 'src'
            source.mkdir()
            for i in range(64):
                (source / f'm{i}.py').touch()
            for platform, jobs, cpus, expected in [
                ('win32', 64, 64, 61), ('win32', 61, 64, 61),
                ('win32', 4, 64, 4), ('win32', 64, 8, 8),
                ('linux', 96, 96, 64), ('linux', 64, 64, 64),
            ]:
                with (
                    self.subTest(platform=platform, jobs=jobs, cpus=cpus),
                    patch.object(builder.sys, 'platform', platform),
                    patch.object(builder.multiprocessing, 'cpu_count', return_value=cpus),
                    patch.object(builder, 'ProcessPoolExecutor') as pool,
                    patch.object(builder, 'as_completed', return_value=[]),
                ):
                    builder.parse_project(str(source), str(Path(folder) / 'out'), parallel=jobs)
                    pool.assert_called_once_with(max_workers=expected)
                    self.assertEqual(pool.return_value.__enter__.return_value.submit.call_count, 64)


if __name__ == '__main__':
    unittest.main()
