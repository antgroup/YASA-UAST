import * as assert from 'assert';
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

describe('PHP refresh status', function () {
    this.timeout(20000);

    let dir: string;
    let snapshot: string;

    beforeEach(() => {
        // Keep the parser import relative to the real src directory, but isolate all writes.
        dir = fs.mkdtempSync(path.join(__dirname, '../.refresh-status-'));
        fs.copyFileSync(path.join(__dirname, 'index.ts'), path.join(dir, 'index.ts'));
        const base = path.join(dir, 'benchmark', 'base');
        fs.mkdirSync(base, { recursive: true });
        fs.writeFileSync(path.join(base, 'sample.php'), '<?php echo 1;');
        snapshot = path.join(base, 'sample.php.json');
    });

    afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

    function refresh(...args: string[]) {
        const result = spawnSync(process.execPath, [
            require.resolve('mocha/bin/mocha.js'), '--require', 'tsx', path.join(dir, 'index.ts'),
            '--refresh', ...args,
        ], { encoding: 'utf8' });
        if (result.error) throw result.error;
        return result;
    }

    it('reports a snapshot write failure through Mocha', () => {
        fs.mkdirSync(snapshot);
        const result = refresh();
        assert.strictEqual(result.status, 1, 'Mocha must fail when the snapshot cannot be written');
        assert.match(result.stderr, /sample\.php\.json/);
    });

    it('finishes writing before Mocha exits even with an unmatched grep', () => {
        const result = refresh('--exit', '--grep', 'absent');
        assert.strictEqual(result.status, 0, result.stderr);
        assert.ok(fs.existsSync(snapshot), 'Mocha exited before writing the snapshot');
        assert.strictEqual(JSON.parse(fs.readFileSync(snapshot, 'utf8')).loc.sourcefile, 'sample.php');
    });
});
