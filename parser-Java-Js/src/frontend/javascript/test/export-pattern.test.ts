import { strict as assert } from 'assert';
import { parse } from '../parser';

function statement(source: string) {
    const ast = parse(source, { sourcefile: 'exports.js' });
    assert.ok(ast.type === 'CompileUnit');
    assert.equal(ast.body.length, 1);
    return ast.body[0];
}

function checkExports(source: string, names: string[]) {
    const result = statement(source);
    assert.ok(result.type === 'Sequence', 'missing declaration');
    const [declaration, ...exports] = result.expressions;
    // Keep source offsets identical when comparing the underlying declaration.
    assert.deepEqual(declaration, statement(source.replace('export ', '       ')));
    const actual = exports.map(entry => {
        assert.ok(entry.type === 'ExportStatement' && entry.argument.type === 'Identifier');
        assert.equal(entry.argument.name, entry.alias.name);
        return entry.alias.name;
    });
    assert.deepEqual(actual, names, 'binding order');
}

describe('Destructured variable exports', () => {
    it('exports aliases and nested bindings without keys, defaults or holes', () => {
        checkExports('export const {x: alias, [key]: [first = fallback(), , third, ...tail], y, ...rest} = load();',
            ['alias', 'first', 'third', 'tail', 'y', 'rest']);
    });

    it('keeps mixed declarators starting with an array pattern', () => {
        checkExports('export let [first,,third] = read(), last = next();', ['first', 'third', 'last']);
    });

    it('keeps mixed declarators ending with an object pattern', () => {
        checkExports('export var z = start(), {x: __tmp2__, b} = finish();', ['z', '__tmp2__', 'b']);
    });

    it('retains the initializer even when the pattern binds no names', () => {
        checkExports('export const {} = effect();', []);
    });
});
