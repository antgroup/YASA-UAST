import * as assert from 'assert';
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

describe('PHP benchmark pairs', function () {
    this.timeout(10000);

    function check(files: string[], errors: string[]) {
        const dir = fs.mkdtempSync(path.join(__dirname, '../.pairs-'));
        try {
            const script = path.join(dir, 'check-benchmarks.ts');
            fs.copyFileSync(path.join(__dirname, 'check-benchmarks.ts'), script);
            const base = path.join(dir, 'benchmark', 'base');
            fs.mkdirSync(base, { recursive: true });
            for (const file of files) fs.writeFileSync(path.join(base, file), file);

            const result = spawnSync(process.execPath, ['--require', require.resolve('tsx/cjs'), script], {
                encoding: 'utf8',
            });
            assert.strictEqual(result.status, errors.length ? 1 : 0, result.stderr);
            assert.deepStrictEqual(result.stderr.trim().split(/\r?\n/).filter(Boolean), errors);
            assert.deepStrictEqual(fs.readdirSync(base).sort(), files.slice().sort());
            for (const file of files) assert.strictEqual(fs.readFileSync(path.join(base, file), 'utf8'), file);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    }

    it('accepts matching names and ignores unrelated JSON', () => {
        check(['带 空格.php', '带 空格.php.json', 'other.json'], []);
    });

    it('reports all missing and orphaned snapshots after renames', () => {
        check(['新 名.php', 'z.php.json', 'a.php', 'b.php.json', 'ok.php', 'ok.php.json'], [
            'Missing snapshot: "a.php.json"',
            'Missing snapshot: "新 名.php.json"',
            'Orphan snapshot: "b.php.json"',
            'Orphan snapshot: "z.php.json"',
        ]);
    });

    it('rejects an empty directory', () => {
        check([], ['No PHP samples found in tests/benchmark/base']);
    });

    it('still reports orphans when no samples remain', () => {
        check(['last.php.json'], [
            'No PHP samples found in tests/benchmark/base',
            'Orphan snapshot: "last.php.json"',
        ]);
    });
});
