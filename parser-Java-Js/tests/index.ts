import 'mocha';
import * as assert from 'assert';
import { parse } from '../src/frontend/javascript/parser';
import * as fs from 'fs';
import * as path from 'path';
import * as globby from 'fast-glob';

describe('object destructuring', () => {
  function declarations(source: string) {
    const ast = parse(source, { sourcefile: 'pattern.ts' });
    assert.ok(ast.type === 'CompileUnit');
    const statement = ast.body[0];
    assert.ok(statement.type === 'Sequence');
    return statement.expressions;
  }

  for (const [key, type] of [['key', 'Identifier'], ["'x'", 'Literal'], ["key + 'y'", 'BinaryExpression']]) {
    it(`preserves the computed key [${key}]`, () => {
      const source = `const {[${key}]: out, key: plain} = obj;`;
      const [object, out, plain] = declarations(source);
      assert.ok(object.type === 'VariableDeclaration' && object.init.type === 'Identifier');
      assert.strictEqual(object.init.name, 'obj');
      assert.ok(out.type === 'VariableDeclaration' && out.init.type === 'MemberAccess');
      const access = out.init;
      assert.strictEqual(access.computed, true, 'Expected a computed property read');
      assert.deepStrictEqual(access.object, object.id);
      assert.strictEqual(access.property.type, type);
      assert.strictEqual(source.slice(access.property.loc.start.column - 1, access.property.loc.end.column - 1), key);
      assert.strictEqual(out.id.name, 'out');
      assert.strictEqual(out.id.loc.start.column, source.indexOf('out') + 1);
      assert.ok(plain.type === 'VariableDeclaration' && plain.init.type === 'MemberAccess');
      assert.strictEqual(plain.init.computed, false);
      assert.ok(plain.init.property.type === 'Identifier' && plain.init.property.name === 'key');
    });
  }

  it('reuses the computed key when excluding it from rest', () => {
    const [object, key, out, rest, remove] = declarations('const {[pick()]: __tmp1__, ...rest} = obj;');
    assert.ok(key.type === 'VariableDeclaration' && key.init.type === 'CallExpression', 'Expected a single saved key');
    assert.ok(key.init.callee.type === 'Identifier' && key.init.callee.name === 'pick');
    assert.ok(object.type === 'VariableDeclaration' && out.type === 'VariableDeclaration');
    assert.strictEqual(out.id.name, '__tmp1__');
    assert.notStrictEqual(key.id.name, out.id.name);
    assert.ok(out.init.type === 'MemberAccess' && out.init.computed);
    assert.deepStrictEqual(out.init.object, object.id);
    assert.deepStrictEqual(out.init.property, key.id);
    assert.ok(rest.type === 'VariableDeclaration' && rest.cloned);
    assert.ok(remove.type === 'UnaryExpression' && remove.operator === 'delete');
    assert.ok(remove.argument.type === 'MemberAccess' && remove.argument.computed);
    assert.deepStrictEqual(remove.argument.object, rest.id);
    assert.deepStrictEqual(remove.argument.property, key.id);
  });

  it('reads the parent before evaluating a nested rest key', () => {
    const [, parent, key, out, rest] = declarations('const {box: {[pick()]: out, ...rest}} = obj;');
    assert.ok(parent.type === 'VariableDeclaration' && parent.init.type === 'MemberAccess');
    assert.ok(parent.init.property.type === 'Identifier' && parent.init.property.name === 'box', 'Expected the parent read first');
    assert.ok(key.type === 'VariableDeclaration' && key.init.type === 'CallExpression');
    assert.ok(out.type === 'VariableDeclaration' && out.init.type === 'MemberAccess');
    assert.deepStrictEqual(out.init.object, parent.id);
    assert.ok(rest.type === 'VariableDeclaration');
    assert.deepStrictEqual(rest.init, parent.id);
  });

  it('reads a computed property once for nested bindings', () => {
    const [, value, a, b] = declarations('const {[pick()]: {a, b}} = obj;');
    assert.ok(value.type === 'VariableDeclaration' && value.init.type === 'MemberAccess');
    assert.strictEqual(value.init.property.type, 'CallExpression', 'Expected a single nested property read');
    assert.strictEqual(value.init.computed, true);
    for (const binding of [a, b]) {
      assert.ok(binding.type === 'VariableDeclaration' && binding.init.type === 'MemberAccess');
      assert.deepStrictEqual(binding.init.object, value.id);
      assert.strictEqual(binding.init.computed, false);
      assert.ok(binding.init.property.type === 'Identifier' && binding.init.property.name === binding.id.name);
    }
  });

  for (const fallback of ['', ' = 3']) {
    it(`evaluates the key before assigning to target().value${fallback}`, () => {
      const ast = parse(`({[pick()]: target().value${fallback}} = obj);`, { sourcefile: 'assignment.js' });
      assert.ok(ast.type === 'CompileUnit');
      const stmt = ast.body[0];
      assert.ok(stmt.type === 'ExpressionStatement' && stmt.expression.type === 'Sequence');
      const [, key, assign] = stmt.expression.expressions;
      assert.ok(key.type === 'VariableDeclaration' && key.init.type === 'CallExpression', 'Expected the key before the assignment target');
      assert.ok(assign.type === 'AssignmentExpression' && assign.left.type === 'MemberAccess');
      assert.strictEqual(assign.left.object.type, 'CallExpression');
      const read = assign.right.type === 'ConditionalExpression' ? assign.right.test : assign.right;
      assert.ok(read.type === 'MemberAccess' && read.computed);
      assert.deepStrictEqual(read.property, key.id);
    });
  }

  it('keeps later temporaries distinct from user bindings', () => {
    const ast = parse('const {[(({k}) => k)(obj)]: x} = obj; const {a: __tmp2__, b} = q;', { sourcefile: 'names.js' });
    assert.ok(ast.type === 'CompileUnit');
    const stmt = ast.body[1];
    assert.ok(stmt.type === 'Sequence');
    const [object, alias, b] = stmt.expressions;
    assert.ok(object.type === 'VariableDeclaration' && alias.type === 'VariableDeclaration');
    assert.strictEqual(alias.id.name, '__tmp2__');
    assert.notStrictEqual(object.id.name, alias.id.name, 'Temporary shadows the alias');
    assert.ok(b.type === 'VariableDeclaration' && b.init.type === 'MemberAccess');
    assert.deepStrictEqual(b.init.object, object.id);
  });
});

// 获取当前版本：优先使用环境变量，否则 fallback 到 package.json
function getCurrentVersion(): string {
  return process.env.UAST_VERSION || require('../package.json').version;
}

// 动态替换 AST 中的 sourcefile 和 version 字段，避免 baseline 混入机器绝对路径。
function normalizeAst(ast: any, stableSourceFile: string, currentVersion: string): any {
  if (!ast || typeof ast !== 'object') return ast;

  const cloned = Array.isArray(ast) ? [...ast] : { ...ast };

  for (const key in cloned) {
    if (Object.prototype.hasOwnProperty.call(cloned, key)) {
      // 替换 sourcefile 为当前环境的真实路径
      if (key === 'sourcefile' && typeof cloned[key] === 'string') {
        cloned[key] = stableSourceFile;
      }
      // 替换 version 为当前版本
      else if (key === 'version' && typeof cloned[key] === 'string') {
        cloned[key] = currentVersion;
      }
      // 删除空的 uri 字段（可选）
      else if (key === 'uri' && cloned[key] === '') {
        delete cloned[key];
      }
      // 递归处理子节点
      else {
        cloned[key] = normalizeAst(cloned[key], stableSourceFile, currentVersion);
      }
      // 删除 _meta._extra.start/end（避免字节偏移差异）
      if (key === '_meta' && cloned[key]?.['_extra']?.hasOwnProperty('start')) {
        const extra = { ...cloned[key]['_extra'] };
        delete extra.start;
        delete extra.end;
        cloned[key] = { ...cloned[key], _extra: extra };
      }
    }
  }
  return cloned;
}

// 用于开发者更新 baseline（会写入当前版本）
function refreshUastJson() {
  const BASE_DIR = path.join(__dirname, 'benchmark', 'base');
  const jsFiles = globby.sync('*.js', { cwd: BASE_DIR });
  const currentVersion = getCurrentVersion();

  console.log(`🔄 Refreshing UAST baselines with version: ${currentVersion}`);

  for (const file of jsFiles) {
    const fullPath = path.join(BASE_DIR, file);
    const content = fs.readFileSync(fullPath, 'utf8');
    const ast = parse(content, { sourcefile: file, language: 'javascript' });

    // ✅ 写入当前版本
    ast.version = currentVersion;

    fs.writeFileSync(`${fullPath}.json`, JSON.stringify(ast, null, 2), 'utf8');
    console.log(`✅ Updated baseline: ${file}.json`);
  }

  console.log('✅ All baselines updated.');
}

// 检查是否是刷新模式
function shouldRefresh(): boolean {
  return process.argv.includes('--refresh') || process.argv.includes('-r');
}

// 主测试逻辑
describe('benchmark for javascript', () => {
  const BASE_DIR = path.join(__dirname, 'benchmark', 'base');
  const jsFiles = globby.sync('*.js', { cwd: BASE_DIR });
  const currentVersion = getCurrentVersion();

  // 如果是刷新模式，只更新 baseline
  if (shouldRefresh()) {
    before(() => {
      refreshUastJson();
      process.exit(0);
    });
    return;
  }

  // 正常测试流程
  for (const jsFile of jsFiles) {
    it(jsFile, () => {
      const fullPath = path.join(BASE_DIR, jsFile);
      const content = fs.readFileSync(fullPath, 'utf8');

      // 实际解析结果
      const actual = parse(content, {
        sourcefile: fullPath,
        language: 'javascript',
      });

      // 读取 baseline
      const baselinePath = `${fullPath}.json`;
      let expected: any;
      try {
        const baselineRaw = fs.readFileSync(baselinePath, 'utf8');
        expected = JSON.parse(baselineRaw);
      } catch (err) {
        assert.fail(`❌ Failed to read baseline ${baselinePath}: ${err}`);
      }

      // ✅ 标准化：替换 sourcefile 和 version，移除 _extra.start/end
      const normalizedExpected = normalizeAst(expected, jsFile, currentVersion);
      const normalizedActual = normalizeAst(actual, jsFile, currentVersion);

      // 字符串化对比（格式化一致）
      const actualStr = JSON.stringify(normalizedActual, null, 2);
      const expectedStr = JSON.stringify(normalizedExpected, null, 2);

      // 断言
      assert.strictEqual(
        actualStr,
        expectedStr,
        `UAST mismatch in ${jsFile}\n\n👉 Run with --refresh to update baselines if changes are expected.`
      );
    });
  }
});
