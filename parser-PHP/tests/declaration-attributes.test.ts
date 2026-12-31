import 'mocha';
import { strict as assert } from 'node:assert';
import * as UAST from '@ant-yasa/uast-spec';
import { init, parse } from '../src/parser';

function declarations(source: string): any[] {
    const unit = parse('<?php\n' + source, { sourcefile: 'attributes.php' });
    assert.ok(UAST.isCompileUnit(unit));
    return unit.body;
}

describe('PHP declaration attributes', () => {
    before(async () => { await init(); });

    it('keeps repeated attributes, groups, qualified names and empty parentheses in order', () => {
        const [cls] = declarations("#[A, \\App\\B()]\n#[A('again')] class Controller {}");
        const [flag, qualified, repeated] = cls._meta.decorators;
        assert.equal(flag.type, 'Identifier');
        assert.equal(flag.name, 'A');
        assert.equal(flag.loc.start.line, 2);
        assert.equal(flag.loc.start.column, 3);
        assert.equal(qualified.callee.name, '\\App\\B');
        assert.deepEqual(qualified.arguments, []);
        assert.equal(repeated.callee.name, 'A');
        assert.equal(repeated.arguments[0].value, 'again');
        assert.equal(repeated.loc.sourcefile, 'attributes.php');
        assert.equal(repeated.loc.start.line, 3);
        assert.equal(repeated.loc.end.column, 13);
        assert.deepEqual(cls.body, []);
    });

    it('keeps named arguments distinct from the method and its parameters', () => {
        const [cls] = declarations("#[Route('/')] class Api { " +
            "#[Inject('items', /* key */ name: 'db')] function run(#[Tag] $x, $y) {} }");
        const [method] = cls.body;
        const [inject] = method._meta.decorators;
        assert.equal(cls._meta.decorators[0].callee.name, 'Route');
        assert.equal(inject.callee.name, 'Inject');
        assert.deepEqual(inject.names, [null, 'name']);
        assert.deepEqual(inject.arguments.map(arg => arg.value), ['items', 'db']);
        assert.equal(inject.arguments[1]._meta.argumentName, 'name');
        assert.equal(method.parameters.length, 2);
        assert.equal(method.parameters[0]._meta.decorators[0].name, 'Tag');
        assert.equal(method.parameters[1]._meta.decorators, undefined);
    });

    it('attaches a grouped declaration to each field or constant separately', () => {
        const [cls] = declarations('class Model { #[Column] public $x, $y; #[Legacy] const A=1, B=2; }');
        const members = cls.body.flatMap(n => n.type === 'Sequence' ? n.expressions : [n]);
        const tags = members.map(n => n._meta.decorators[0]);
        assert.deepEqual(tags.map(n => n.name), ['Column', 'Column', 'Legacy', 'Legacy']);
        assert.notEqual(tags[0], tags[1]);
        assert.notEqual(tags[2], tags[3]);
    });

    it('keeps attributes on functions, promoted parameters and closures', () => {
        const [fn, cls, closure, arrow] = declarations(
            '#[Exported] function save(#[Items] ...$args) {} ' +
            'class Data { function __construct(#[Key] public $id) {} } ' +
            '$f = #[First] function() {}; $g = #[Second] fn() => 1;');
        assert.equal(fn._meta.decorators[0].name, 'Exported');
        assert.equal(fn.parameters[0]._meta.decorators[0].name, 'Items');
        const [ctor] = cls.body;
        assert.equal(ctor.parameters[0]._meta.decorators[0].name, 'Key');
        assert.equal(ctor._meta.decorators, undefined);
        assert.equal((closure.expression ?? closure).right._meta.decorators[0].name, 'First');
        assert.equal((arrow.expression ?? arrow).right._meta.decorators[0].name, 'Second');
    });

    it('preserves the declaration kind without adding decorators to unmarked siblings', () => {
        const nodes = declarations('#[Marker] interface A {} #[Marker] trait B {} #[Marker] enum C {} class D {}');
        assert.deepEqual(nodes.slice(0, 3).map(n => n._meta.kind), ['interface', 'trait', 'enum']);
        for (const node of nodes.slice(0, 3)) assert.equal(node._meta.decorators[0].name, 'Marker');
        assert.equal(nodes[3]._meta.decorators, undefined);
    });
});
