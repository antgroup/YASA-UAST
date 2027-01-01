import { strict as assert } from 'assert';
import { parse } from '../parser';

function statements(source: string) {
    const tree = parse(source, { sourcefile: 'example.ts', language: 'typescript' });
    return JSON.parse(JSON.stringify(tree)).body;
}

describe('TypeScript function namespaces', () => {
    it('keeps calls and exposes only the exported functions', () => {
        const body = statements(`
            function helper() { return 3 }
            namespace Box {
                type Result = number;
                export function run(): Result { return helper() }
                function helper() { return ping() }
                export function call() { return ping() }
            }
            Box.call();
        `);
        assert.strictEqual(body[1].type, 'VariableDeclaration', 'namespace binding');
        assert.strictEqual(body.length, 3);
        const [outer, box, use] = body;
        assert.strictEqual(outer.id.name, 'helper');
        assert.strictEqual(box.id.name, 'Box');
        assert.strictEqual(box.init.type, 'CallExpression');
        const [run, local, call, result] = box.init.callee.body.body;
        assert.deepStrictEqual([run.id.name, local.id.name, call.id.name], ['run', 'helper', 'call']);
        assert.strictEqual(run.body.body[0].body[0].argument.callee.name, 'helper');
        assert.strictEqual(call.body.body[0].body[0].argument.callee.name, 'ping');
        assert.strictEqual(call.id.loc.start.line, 7);
        const properties = result.argument.properties;
        assert.deepStrictEqual(properties.map(p => [p.key.name, p.value.name]), [['run', 'run'], ['call', 'call']]);
        assert.strictEqual(use.expression.callee.object.name, 'Box');
        assert.strictEqual(use.expression.callee.property.name, 'call');
    });

    it('exports the namespace binding without repeating its initializer', () => {
        const [stmt] = statements('export namespace Box { export function call() { return ping() } }');
        assert.strictEqual(stmt.type, 'Sequence', 'namespace export');
        const [decl, exp] = stmt.expressions;
        assert.strictEqual(decl.id.name, 'Box');
        assert.strictEqual(exp.type, 'ExportStatement');
        assert.strictEqual(exp.argument.type, 'Identifier');
        assert.strictEqual(exp.argument.name, decl.id.name);
        assert.strictEqual(exp.alias.name, 'Box');
    });

    it('keeps ambient and type-only namespaces out of runtime bindings', () => {
        const body = statements(`
            declare namespace External { function call(): number }
            namespace Types { export interface Entry {} export type Key = string }
        `);
        assert.deepStrictEqual(body.map(n => n.type), ['Noop', 'Noop']);
    });

    it('does not replace merged or nested declarations with partial objects', () => {
        const body = statements(`
            namespace A { export function one() {} }
            namespace A { export function two() {} }
            class B {}
            namespace B { export function three() {} }
            namespace C { export function four() {} export namespace Inner {} }
            namespace D { export function five() {} export const value = 1; }
        `);
        assert.deepStrictEqual(body.map(n => n.type), ['Noop', 'Noop', 'ClassDefinition', 'Noop', 'Noop', 'Noop']);
    });

    it('keeps destructuring temporaries separate from surrounding user bindings', () => {
        const [box, decl] = statements(`
            namespace Box { export function run({x}: {x:number}, __tmp0__: number) { return x + __tmp0__ } }
            const {a: __tmp1__, b} = obj;
        `);
        assert.strictEqual(box.type, 'VariableDeclaration', 'parameter binding');
        const [cache, alias, last] = decl.expressions;
        assert.notStrictEqual(cache.id.name, alias.id.name, 'outer temporary collision');
        assert.strictEqual(last.init.object.name, cache.id.name);
        const run = box.init.callee.body.body[0];
        assert.notStrictEqual(run.parameters[0].id.name, run.parameters[1].id.name);
    });

    it('keeps the file parseable when a function body cannot be lowered', () => {
        const [box, after] = statements(`
            namespace Box {
                export function call() {
                    let target = {y: 2};
                    ({x: target.y as number} = {x: 1});
                    return target.y;
                }
            }
            const after = 1;
        `);
        assert.strictEqual(box.type, 'Noop');
        assert.strictEqual(after.id.name, 'after');
    });
});
