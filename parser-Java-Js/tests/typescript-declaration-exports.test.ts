import 'mocha';
import { strict as assert } from 'assert';
import * as UAST from '@ant-yasa/uast-spec';
import { parse } from '../src/frontend/javascript/parser';

function exportedNames(source: string) {
  const unit = parse(source, { sourcefile: 'api.ts', language: 'typescript' });
  const names: string[] = [];
  UAST.traverseFast(unit, node => {
    if (UAST.isExportStatement(node) && node.alias) {
      names.push(node.alias.name);
    }
  });
  return names;
}

describe('TypeScript declaration and implementation exports', () => {
  it('omits exported type aliases and ambient functions', () => {
    assert.deepEqual(exportedNames(`
      export type Parse = (s: string) => number;
      export declare function load(s: string): number;
    `), []);
  });

  it('exports an overload implementation exactly once', () => {
    assert.deepEqual(exportedNames(`
      export function format(x: string): string;
      export function format(x: number): string;
      export function format(x: string | number): string { return String(x); }
    `), ['format']);
  });

  it('keeps a runtime alias next to erased declarations', () => {
    assert.deepEqual(exportedNames(`
      export type Size = number;
      export declare function load(): Size;
      function size(): Size { return 42; }
      export { size as length };
    `), ['length']);
  });
});
