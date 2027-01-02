import { strict as assert } from 'assert';
import { parse } from '../parser';

function statements(source: string) {
    const unit = parse(source, { sourcefile: 'imports.ts' });
    assert.ok(unit.type === 'CompileUnit');
    return unit.body;
}

describe('External import-equals declarations', () => {
    it('erases explicit type imports with and without export', () => {
        const body = statements('import type A = require("./a"); export import type B = require("./b");');
        assert.deepEqual(body.map(node => node.type), ['Noop', 'Noop'], 'type-only imports');
    });

    it('exports a reference to the single local import binding', () => {
        const body = statements('export import values = require("./values");');
        assert.equal(body.length, 1);
        const [stmt] = body;
        assert.ok(stmt.type === 'Sequence', 'missing export');
        assert.equal(stmt.expressions.length, 2);
        const [binding, exported] = stmt.expressions;
        assert.ok(binding.type === 'VariableDeclaration' && binding.id.type === 'Identifier');
        assert.equal(binding.id.name, 'values');
        assert.ok(binding.init?.type === 'ImportExpression' && binding.init.from.type === 'Literal');
        assert.equal(binding.init.from.value, './values');
        assert.ok(exported.type === 'ExportStatement');
        assert.deepEqual(exported.argument, binding.id);
        assert.deepEqual(exported.alias, binding.id);
    });

    it('keeps a value named type and skips namespace aliases', () => {
        const body = statements('import type = require("./values"); import local = Lib.tools; export import api = Lib;');
        assert.deepEqual(body.map(node => node.type), ['VariableDeclaration', 'Noop', 'Noop']);
        const [binding] = body;
        assert.ok(binding.type === 'VariableDeclaration' && binding.id.type === 'Identifier');
        assert.equal(binding.id.name, 'type');
        assert.equal(binding.init?.type, 'ImportExpression');
    });
});
