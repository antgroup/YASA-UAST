import 'mocha';
import * as assert from 'assert';
import { parse } from '../src/frontend/javascript/parser';
import * as fs from 'fs';
import * as path from 'path';
import * as globby from 'fast-glob';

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

describe('optional chaining and tagged template literals', () => {
  function parseInit(exprSource: string, sourcefile = 'expr.ts'): any {
    const ast: any = parse(`const value = ${exprSource};`, { sourcefile });
    assert.strictEqual(ast.type, 'CompileUnit');
    const decl = ast.body[0];
    assert.strictEqual(decl.type, 'VariableDeclaration');
    return decl.init;
  }

  it('lowers OptionalMemberExpression with MemberAccess in consequent and null in alternative', () => {
    const cond = parseInit('obj?.prop');
    assert.strictEqual(cond.type, 'ConditionalExpression');
    assert.strictEqual(cond.test.type, 'Identifier');
    assert.strictEqual(cond.test.name, 'obj');
    assert.strictEqual(cond.consequent.type, 'MemberAccess');
    assert.strictEqual(cond.consequent.object.name, 'obj');
    assert.strictEqual(cond.consequent.property.name, 'prop');
    assert.strictEqual(cond.consequent.computed, false);
    assert.strictEqual(cond.alternative.type, 'Literal');
    assert.strictEqual(cond.alternative.literalType, 'null');
    assert.strictEqual(cond.alternative.value, null);
  });

  it('lowers computed OptionalMemberExpression with computed=true in consequent', () => {
    const cond = parseInit('arr?.[idx]');
    assert.strictEqual(cond.type, 'ConditionalExpression');
    assert.strictEqual(cond.consequent.type, 'MemberAccess');
    assert.strictEqual(cond.consequent.computed, true);
    assert.strictEqual(cond.consequent.property.name, 'idx');
    assert.strictEqual(cond.alternative.type, 'Literal');
    assert.strictEqual(cond.alternative.literalType, 'null');
  });

  it('lowers OptionalCallExpression with CallExpression in consequent and null in alternative', () => {
    const cond = parseInit('fn?.(a, b)');
    assert.strictEqual(cond.type, 'ConditionalExpression');
    assert.strictEqual(cond.test.type, 'Identifier');
    assert.strictEqual(cond.test.name, 'fn');
    assert.strictEqual(cond.consequent.type, 'CallExpression');
    assert.strictEqual(cond.consequent.callee.name, 'fn');
    assert.strictEqual(cond.consequent.arguments.length, 2);
    assert.strictEqual(cond.consequent.arguments[0].name, 'a');
    assert.strictEqual(cond.consequent.arguments[1].name, 'b');
    assert.strictEqual(cond.alternative.type, 'Literal');
    assert.strictEqual(cond.alternative.literalType, 'null');
    assert.strictEqual(cond.alternative.value, null);
  });

  it('preserves chained optional member access and optional call', () => {
    const cond = parseInit('user?.profile?.getName?.(arg)');
    assert.strictEqual(cond.type, 'ConditionalExpression');
    assert.strictEqual(cond.consequent.type, 'CallExpression');
    assert.strictEqual(cond.consequent.arguments[0].name, 'arg');
    assert.strictEqual(cond.consequent.callee.type, 'ConditionalExpression');
    assert.strictEqual(cond.consequent.callee.consequent.type, 'MemberAccess');
    assert.strictEqual(cond.consequent.callee.consequent.property.name, 'getName');
    assert.strictEqual(cond.alternative.literalType, 'null');
  });

  it('lowers TaggedTemplateExpression to CallExpression with quasis array and interpolated args', () => {
    const call = parseInit('sql`SELECT * FROM users WHERE id = ${userId} AND role = ${role}`');
    assert.strictEqual(call.type, 'CallExpression');
    assert.strictEqual(call._meta.isTaggedTemplate, true);
    assert.strictEqual(call.callee.type, 'Identifier');
    assert.strictEqual(call.callee.name, 'sql');
    assert.strictEqual(call.arguments.length, 3);

    const quasis = call.arguments[0];
    assert.strictEqual(quasis.type, 'ObjectExpression');
    assert.strictEqual(quasis._meta.isArray, true);
    assert.deepStrictEqual(
      quasis.properties.map((p: any) => p.value.value),
      ['SELECT * FROM users WHERE id = ', ' AND role = ', '']
    );
    assert.strictEqual(call.arguments[1].name, 'userId');
    assert.strictEqual(call.arguments[2].name, 'role');
  });

  it('handles TaggedTemplateExpression without interpolations', () => {
    const call = parseInit('css`color: red;`');
    assert.strictEqual(call.type, 'CallExpression');
    assert.strictEqual(call._meta.isTaggedTemplate, true);
    assert.strictEqual(call.callee.name, 'css');
    assert.strictEqual(call.arguments.length, 1);
    assert.deepStrictEqual(
      call.arguments[0].properties.map((p: any) => p.value.value),
      ['color: red;']
    );
  });

  it('handles member tag, TypeScript type arguments, and invalid raw escapes in tagged templates', () => {
    const call = parseInit('prisma.$queryRaw<User>`\\unicode ${id}`');
    assert.strictEqual(call.type, 'CallExpression');
    assert.strictEqual(call.callee.type, 'MemberAccess');
    assert.strictEqual(call.callee.object.name, 'prisma');
    assert.strictEqual(call.callee.property.name, '$queryRaw');
    assert.strictEqual(call.arguments.length, 2);
    assert.strictEqual(call.arguments[0].properties[0].value.value, '\\unicode ');
    assert.strictEqual(call.arguments[1].name, 'id');
  });

  it('handles tagged template nested inside optional chaining', () => {
    const cond = parseInit('sql`SELECT ${id}`?.rows');
    assert.strictEqual(cond.type, 'ConditionalExpression');
    assert.strictEqual(cond.test.type, 'CallExpression');
    assert.strictEqual(cond.consequent.type, 'MemberAccess');
    assert.strictEqual(cond.consequent.object.type, 'CallExpression');
    assert.strictEqual(cond.consequent.property.name, 'rows');
    assert.strictEqual(cond.alternative.literalType, 'null');
  });
});
