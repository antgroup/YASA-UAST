import * as assert from 'assert';
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

describe('PHP snapshot refresh', function () {
    this.timeout(20000);

    let dir: string;
    let base: string;
    const snapshot = (name: string) => fs.readFileSync(path.join(base, name + '.json'), 'utf8');
    const run = (...args: string[]) => spawnSync(process.execPath, [
        '--require', require.resolve('tsx/cjs'), path.join(dir, 'index.ts'), ...args,
    ], { encoding: 'utf8' });

    beforeEach(() => {
        // A sibling of tests keeps the real parser import but isolates all snapshot writes.
        dir = fs.mkdtempSync(path.join(__dirname, '../.refresh-'));
        fs.copyFileSync(path.join(__dirname, 'index.ts'), path.join(dir, 'index.ts'));
        base = path.join(dir, 'benchmark', 'base');
        fs.mkdirSync(base, { recursive: true });
        for (const name of ['one.php', 'two.php']) {
            fs.writeFileSync(path.join(base, name), '<?php echo 1;');
            fs.writeFileSync(path.join(base, name + '.json'), 'stale');
        }
    });

    afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

    it('refreshes only the named sample', () => {
        const result = run('--refresh', '--sample', 'two.php');
        assert.strictEqual(result.status, 0, result.stderr);
        assert.strictEqual(JSON.parse(snapshot('two.php')).loc.sourcefile, 'two.php');
        assert.strictEqual(snapshot('one.php'), 'stale', 'unselected snapshot changed');
    });

    it('reports an unknown sample as a failure through Mocha', () => {
        const result = spawnSync(process.execPath, [
            require.resolve('mocha/bin/mocha.js'), '--require', 'tsx', path.join(dir, 'index.ts'),
            '--refresh', '--sample', 'missing.php',
        ], { encoding: 'utf8' });
        assert.strictEqual(result.status, 1, 'Mocha must fail for an unknown sample');
        assert.match(result.stderr, /--sample/);
        assert.strictEqual(snapshot('one.php'), 'stale');
        assert.strictEqual(snapshot('two.php'), 'stale');
    });

    it('rejects an invalid selection before writing', () => {
        for (const args of [['--sample='], ['--sample', './one.php'], ['--sample', 'one.php', '--sample', 'two.php']]) {
            const result = run('-r', ...args);
            assert.strictEqual(result.status, 1, 'invalid selection must fail');
            assert.match(result.stderr, /--sample/);
            assert.strictEqual(snapshot('one.php'), 'stale');
            assert.strictEqual(snapshot('two.php'), 'stale');
        }
    });

    it('still refreshes all samples without a selector', () => {
        const result = run('-r');
        assert.strictEqual(result.status, 0, result.stderr);
        for (const name of ['one.php', 'two.php']) {
            assert.strictEqual(JSON.parse(snapshot(name)).loc.sourcefile, name);
        }
    });
});
