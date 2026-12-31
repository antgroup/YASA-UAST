import 'mocha';
import * as assert from 'assert';
import * as UAST from '@ant-yasa/uast-spec';
import { parse } from '../src/frontend/javascript/parser';

function members(source: string, sourcefile = 'Counter.js'): any[] {
    const unit = parse(source, { sourcefile });
    assert.ok(UAST.isCompileUnit(unit));
    const owner = unit.body[0];
    assert.ok(UAST.isClassDefinition(owner));
    return owner.body;
}

function collect(root: UAST.Node, type: string): any[] {
    const nodes: UAST.Node[] = [];
    UAST.traverseFast(root, node => {
        if (node.type === type) nodes.push(node);
    });
    return nodes;
}

function checkPrivate(id: UAST.Identifier, name: string, source: string, sourcefile = 'Counter.js') {
    assert.strictEqual(id.type, 'Identifier');
    assert.strictEqual(id.name, name);
    assert.strictEqual(id._meta.isPrivate, true);
    assert.strictEqual(id.loc.sourcefile, sourcefile);
    const { start, end } = id.loc;
    assert.strictEqual(start.line, end.line);
    assert.strictEqual(source.split('\n')[start.line - 1].slice(start.column - 1, end.column - 1), name);
}

describe('ECMAScript private members', function () {
    // The first parse loads the Babel presets when this suite runs on its own.
    this.timeout(30000);

    it('distinguishes fields and methods on declarations, reads, writes and calls', () => {
        const source = `class Counter {
            #value = 1;
            value = 2;
            #read() { return this.#value; }
            read() { this.#value = this.value; return this.#read(); }
        }`;
        const [hidden, visible, helper, read] = members(source);
        checkPrivate(hidden.id, '#value', source);
        checkPrivate(helper.id, '#read', source);
        assert.strictEqual(visible.id.name, 'value');
        assert.strictEqual(read.id.name, 'read');
        checkPrivate(collect(helper, 'MemberAccess')[0].property, '#value', source);
        const [assignment] = collect(read, 'AssignmentExpression');
        checkPrivate(assignment.left.property, '#value', source);
        assert.strictEqual(assignment.right.property.name, 'value');
        const [call] = collect(read, 'CallExpression');
        checkPrivate(call.callee.property, '#read', source);
        assert.strictEqual(call.callee.property.loc.start.line, 5);
    });

    it('distinguishes private membership checks from string keys', () => {
        const source = `class Counter {
            #value;
            has(obj) { return #value in obj && '#value' in obj; }
        }`;
        const [, has] = members(source);
        const tests = collect(has, 'BinaryExpression').filter(n => n.operator === 'in');
        assert.strictEqual(tests.length, 2);
        checkPrivate(tests[0].left, '#value', source);
        assert.strictEqual(tests[1].left.type, 'Literal');
        assert.strictEqual(tests[1].left.value, '#value');
    });

    it('keeps a computed public field with the same spelling separate from a private field', () => {
        const source = `class Counter {
            #value = 1;
            ['#value'] = 2;
            read() { return this['#value'] + this.#value; }
        }`;
        const [hidden, computed, read] = members(source);
        checkPrivate(hidden.id, '#value', source);
        assert.strictEqual(computed.id.name, '#value');
        assert.strictEqual(computed.id._meta.isPrivate, false);
        assert.strictEqual(computed._meta.computed, true);
        assert.strictEqual(computed.id.loc.sourcefile, 'Counter.js');
        assert.strictEqual(computed.id.loc.start.line, 3);
        const { start, end } = computed.id.loc;
        assert.strictEqual(source.split('\n')[2].slice(start.column - 1, end.column - 1), "'#value'");
        const [publicAccess, privateAccess] = collect(read, 'MemberAccess');
        assert.strictEqual(publicAccess.computed, true);
        assert.strictEqual(publicAccess.property.type, 'Literal');
        assert.strictEqual(publicAccess.property.value, '#value');
        assert.strictEqual(privateAccess.computed, false);
        checkPrivate(privateAccess.property, '#value', source);
    });

    it('does not turn a TypeScript private modifier into a native private name', () => {
        const source = 'class Counter { private value!: Model; #value!: Model; }';
        const [typed, native] = members(source, 'Counter.ts');
        assert.strictEqual(typed.id.name, 'value');
        assert.notStrictEqual(typed.id._meta.isPrivate, true);
        checkPrivate(native.id, '#value', source, 'Counter.ts');
        assert.strictEqual(typed.varType.id.name, 'Model');
        assert.strictEqual(native.varType.id.name, 'Model');
    });

    it('retains static, async and generator flags for private and public methods', () => {
        const source = `class Counter {
            static async *#updates() { yield 1; }
            static async *updates() { yield 2; }
        }`;
        const [hidden, visible] = members(source);
        for (const method of [hidden, visible]) {
            assert.strictEqual(method._meta.static, true);
            assert.strictEqual(method._meta.async, true);
            assert.strictEqual(method._meta.generator, true);
        }
        checkPrivate(hidden.id, '#updates', source);
        assert.strictEqual(visible.id.name, 'updates');
    });
});
