import { strict as assert } from 'assert';
import { parse } from '../src/frontend/javascript/parser';

function first(source: string): any {
  return parse(source, { language: 'javascript', sourcefile: 'demo.js' }).body[0];
}

describe('dynamic import', () => {
  it('keeps the import keyword and its source span', () => {
    const call = first('import("./lib.js")').expression;
    assert.equal(call.type, 'CallExpression');
    assert.equal(call.callee.type, 'Identifier');
    assert.equal(call.callee.name, 'import');
    assert.equal(call.callee.loc.sourcefile, 'demo.js');
    assert.equal(call.callee.loc.start.column, 1);
    assert.equal(call.callee.loc.end.column, 7);
    assert.equal(call.arguments[0].value, './lib.js');
  });

  it('retains nonliteral specifiers and import options', () => {
    const call = first('import(path, { with: { type: "json" } })').expression;
    assert.equal(call.callee.name, 'import');
    assert.equal(call.arguments[0].name, 'path');
    const options = call.arguments[1].properties[0];
    assert.equal(options.key.name, 'with');
    assert.equal(options.value.properties[0].value.value, 'json');
  });

  it('preserves the inner call in a promise chain', () => {
    const call = first('import("./" + name).then(load)').expression;
    assert.equal(call.callee.property.name, 'then');
    assert.equal(call.callee.object.callee.name, 'import');
    assert.equal(call.callee.object.arguments[0].operator, '+');
  });

  it('keeps static imports and methods named import distinct', () => {
    assert.equal(first('import "./lib.js"').expressions[0].init.type, 'ImportExpression');
    assert.equal(first('obj.import(path)').expression.callee.type, 'MemberAccess');
  });
});
