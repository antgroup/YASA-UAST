import 'mocha';
import { strict as assert } from 'node:assert';
import { init, parse } from '../src/parser';

function body(source: string): any[] {
    const unit: any = parse('<?php\n' + source, { sourcefile: 'types.php' });
    return unit.body;
}

describe('PHP declared types', () => {
    before(async () => { await init(); });

    it('keeps qualified names and nullable syntax separate from defaults', () => {
        const [fn] = body('function read(\\Vendor\\File $file, ?string $part = null): ?Result {}');
        const [file, part] = fn.parameters;
        assert.equal(file.varType.type, 'ScopedType');
        assert.equal(file.varType.id.name, '\\Vendor\\File');
        assert.equal(part.varType.type, 'PrimitiveType');
        assert.equal(part.varType.id.name, 'string');
        assert.equal(part.varType._meta.nullable, true);
        assert.equal(part.init.value, null);
        assert.equal(fn.returnType.id.name, 'Result');
        assert.equal(fn.returnType._meta.nullable, true);
        assert.equal(fn.returnType.loc.sourcefile, 'types.php');
        assert.equal(fn.returnType.loc.start.line, 2);
        assert.equal(fn.returnType.id.loc.start.column, fn.returnType.loc.start.column + 1);
    });

    it('preserves constructor promotion, member declarations and void methods', () => {
        const [cls] = body('class Store { protected int $a, $b = 1; ' +
            'public function __construct(private readonly Repo $repo) {} ' +
            'public function clear(): void {} }');
        const fields = cls.body.flatMap(n => n.type === 'Sequence' ? n.expressions : [n]);
        const [a, b, ctor, clear] = fields;
        assert.equal(a.varType.id.name, 'int');
        assert.equal(b.varType.id.name, 'int');
        assert.notEqual(a.varType, b.varType);
        assert.equal(b.init.value, 1);
        assert.equal(a._meta.visibility, 'protected');
        assert.equal(ctor._meta.isConstructor, true);
        assert.equal(ctor.parameters[0].varType.id.name, 'Repo');
        assert.equal(ctor.parameters[0]._meta.visibility, 'private');
        assert.equal(ctor.parameters[0]._meta.readonly, true);
        const assignment = ctor.body.body[0].expression;
        assert.equal(assignment.left.object.type, 'ThisExpression');
        assert.equal(assignment.left.property.name, 'repo');
        assert.equal(assignment.right.name, 'repo');
        assert.equal(clear.returnType.type, 'VoidType');
    });

    it('uses a common type representation on closures and arrow functions', () => {
        const list = body('$f = fn(int ...$xs): int => 1; $g = function (Item $x): bool { return true; };');
        const [arrow, closure] = list.map(node => (node.expression ?? node).right);
        assert.equal(arrow.parameters[0].varType.id.name, 'int');
        assert.equal(arrow.parameters[0]._meta.variadic, true);
        assert.equal(arrow.returnType.id.name, 'int');
        assert.equal(closure.parameters[0].varType.id.name, 'Item');
        assert.equal(closure.returnType.id.name, 'bool');
    });

    it('retains the complete spelling of composite types without selecting one member', () => {
        const [fn] = body('function merge(A&B $left, int|float $n): (C&D)|E {}');
        const types = [...fn.parameters.map(p => p.varType), fn.returnType];
        assert.deepEqual(types.map(t => t._meta.phpDeclaredType), ['A&B', 'int|float', '(C&D)|E']);
        assert.ok(types.every(t => t.type === 'DynamicType'));
    });

    it('distinguishes explicit mixed and never from missing annotations', () => {
        const [fn, plain] = body('function stop(mixed $v): never { throw new Exception(); } function plain($x) {}');
        assert.equal(fn.parameters[0].varType.id.name, 'mixed');
        assert.equal(fn.returnType.id.name, 'never');
        assert.equal(plain.parameters[0].varType.type, 'DynamicType');
        assert.equal(plain.returnType.type, 'DynamicType');
        assert.equal(plain.returnType._meta.phpDeclaredType, undefined);
    });
});
