import 'mocha';
import { strict as assert } from 'assert';
import { parse as parseJS } from '../src/frontend/javascript/parser';
import { parse as parseJava } from '../src/frontend/java/parser';

describe('variadic parameter metadata', () => {
  function check(params: any[], legacyFlag: string) {
    assert.equal(params.length, 2);
    assert.equal(params[0]._meta.parameterKind, undefined);
    assert.equal(params[1]._meta.parameterKind, 'vararg');
    assert.equal(params[1]._meta[legacyFlag], true);
  }

  it('marks the rest parameter of a JS function but not a default argument', () => {
    const root: any = parseJS('function f(a = 0, ...args) {}', { sourcefile: 'f.js' });
    check(root.body[0].parameters, 'isRestElement');
  });

  it('marks rest parameters on typed arrow functions', () => {
    const root: any = parseJS('const f = (a: string, ...args: number[]) => a;', { sourcefile: 'f.ts' });
    check(root.body[0].init.parameters, 'isRestElement');
  });

  it('distinguishes a rest binding inside an array pattern from a rest parameter', () => {
    const root: any = parseJS('function f([a, ...tail], ...args) {}', { sourcefile: 'f.js' });
    check(root.body[0].parameters, 'isRestElement');
  });

  it('marks Java varargs but not array parameters on methods and constructors', () => {
    const root: any = parseJava('class C { C(int[] a, int... b) {} void f(int[] a, final int... b) {} }',
      { sourcefile: 'C.java' });
    const [ctor, method] = root.body[0].body;
    check(ctor.parameters, 'rest');
    check(method.parameters, 'rest');
  });
});
