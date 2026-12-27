import * as path from 'path';
import fastGlob from 'fast-glob';

const cwd = path.join(__dirname, 'benchmark', 'base');
const samples = new Set(fastGlob.sync('*.php', { cwd }));
const snapshots = new Set(fastGlob.sync('*.php.json', { cwd }));

function report(message: string) {
    console.error(message);
    process.exitCode = 1;
}

if (samples.size === 0) report('No PHP samples found in tests/benchmark/base');

for (const sample of [...samples].sort()) {
    const snapshot = sample + '.json';
    if (!snapshots.has(snapshot)) report('Missing snapshot: ' + JSON.stringify(snapshot));
}

for (const snapshot of [...snapshots].sort()) {
    const sample = snapshot.slice(0, -'.json'.length);
    if (!samples.has(sample)) report('Orphan snapshot: ' + JSON.stringify(snapshot));
}

if (!process.exitCode) console.log('PHP benchmark pairs: ' + samples.size);
