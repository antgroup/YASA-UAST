import 'mocha';
import { strict as assert } from 'assert';
import { parse } from '../src/frontend/javascript/parser';

function parseBody(source: string): any[] {
  const unit: any = parse(source, { sourcefile: 'imports.ts' });
  assert.equal(unit.type, 'CompileUnit');
  return unit.body;
}

describe('TypeScript import-equals declarations', () => {
  it('keeps the binding and literal module source of an external import', () => {
    const [decl] = parseBody('import tool = require("@scope/tool");');
    assert.equal(decl.type, 'VariableDeclaration');
    assert.equal(decl.id.name, 'tool');
    assert.equal(decl.init.type, 'ImportExpression');
    assert.equal(decl.init.from.type, 'Literal');
    assert.equal(decl.init.from.literalType, 'string');
    assert.equal(decl.init.from.value, '@scope/tool');
  });

  for (const target of ['SDK.Types', 'SDK']) {
    it(`does not invent a module source for an alias of ${target}`, () => {
      const nodes = parseBody(`import Alias = ${target};`);
      assert.deepEqual(nodes.map(n => n.type), ['Noop']);
    });
  }

  it('preserves statement order and source lines when aliases surround an import', () => {
    const nodes = parseBody([
      'import Types = SDK.Types;',
      'import tool = require("@scope/tool");',
      'import Alias = SDK;',
      'tool.run();',
    ].join('\n'));
    assert.deepEqual(nodes.map(n => n.type), [
      'Noop', 'VariableDeclaration', 'Noop', 'ExpressionStatement',
    ]);
    assert.equal(nodes[1].init.from.loc.start.line, 2);
    const call = nodes[3].expression;
    assert.equal(call.type, 'CallExpression');
    assert.equal(call.callee.object.name, 'tool');
    assert.equal(call.callee.property.name, 'run');
    assert.equal(call.loc.start.line, 4);
  });
});
