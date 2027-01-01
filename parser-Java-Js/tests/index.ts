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

if (!shouldRefresh()) describe('Java anonymous instance initializers', () => {
  const { parse: parseJava } = require('../src/frontend/java/parser');

  function creation(expression: string) {
    const source = 'class Demo { Object value = ' + expression + '; }';
    return parseJava(source, { sourcefile: 'Demo.java' }).body[0].body[0].init;
  }

  it('keeps scoped blocks between field initializers after construction', () => {
    const seq = creation('new Base(arg()) {\n int a = first();\n { mark(this); }\n int b = next();\n { finish(); }\n}');
    const [tmp, a, block, b, last, result] = seq.expressions;
    assert.strictEqual(seq.expressions.length, 6, 'creation order');
    assert.strictEqual(tmp.init.callee.name, 'Base');
    assert.deepStrictEqual(tmp.init.arguments.map((x: any) => x.callee.name), ['arg']);
    assert.deepStrictEqual([a, b].map(x => [x.left.object.name, x.left.property.name, x.right.init.callee.name]),
      [[tmp.id.name, 'a', 'first'], [tmp.id.name, 'b', 'next']]);
    assert.deepStrictEqual([block, last].map(x => [x.type, x.body[0].callee.name]),
      [['ScopedStatement', 'mark'], ['ScopedStatement', 'finish']]);
    assert.strictEqual(block.body[0].arguments[0].name, tmp.id.name);
    assert.strictEqual(block.body[0].loc.start.line, 3);
    assert.deepStrictEqual(result, tmp.id);
  });

  it('makes methods available without running their bodies or static blocks', () => {
    const seq = creation('new Object() { static { once(); } { this.run(); } void run() { later(this); } }');
    assert.strictEqual(seq.expressions.length, 4, 'instance block only');
    const [tmp, method, block, result] = seq.expressions;
    assert.strictEqual(method.right.type, 'FunctionDefinition');
    assert.strictEqual(method.left.property.name, 'run');
    assert.strictEqual(method.right.body.body[0].callee.name, 'later');
    assert.strictEqual(method.right.body.body[0].arguments[0].type, 'ThisExpression');
    assert.strictEqual(block.body[0].callee.object.name, tmp.id.name);
    assert.strictEqual(block.body[0].callee.property.name, 'run');
    assert.deepStrictEqual(result, tmp.id);
  });

  it('separates nested receivers and captures the instance in a lambda', () => {
    const seq = creation('new Object() { Object self = this; { Object o = new Base(this) { { inner(this); } }; '
      + 'Runnable r = () -> use(this); outer(this); } }');
    assert.strictEqual(seq.expressions.length, 4, 'outer block');
    const [tmp, self, block] = seq.expressions;
    const [local, lambda, call] = block.body;
    const [nested, inner, result] = local.init.expressions;
    assert.notStrictEqual(nested.id.name, tmp.id.name);
    assert.strictEqual(inner.body[0].arguments[0].name, nested.id.name);
    assert.deepStrictEqual(result, nested.id);
    const capture = lambda.init.body.body[0].arguments[0];
    for (const ref of [self.right.init, nested.init.arguments[0], capture, call.arguments[0]]) {
      assert.strictEqual(ref.name, tmp.id.name);
    }
  });

  it('preserves the enclosing expression on a qualified creation', () => {
    const seq = creation('owner().new Inner(arg()) { { mark(this); } }');
    assert.strictEqual(seq.type, 'Sequence', 'qualified creation');
    const [tmp, block, result] = seq.expressions;
    assert.strictEqual(tmp.init.callee.object.callee.name, 'owner');
    assert.strictEqual(tmp.init.callee.property.name, 'Inner');
    assert.strictEqual(tmp.init.arguments[0].callee.name, 'arg');
    assert.strictEqual(block.body[0].arguments[0].name, tmp.id.name);
    assert.deepStrictEqual(result, tmp.id);
  });

  it('leaves plain creation and static-only blocks alone', () => {
    assert.strictEqual(creation('new Object()').type, 'NewExpression');
    assert.strictEqual(creation('owner().new Inner() { void run() {} }').type, 'NewExpression');
    const seq = creation('new Object() { static { once(); } }');
    assert.strictEqual(seq.expressions.length, 2);
    assert.deepStrictEqual(seq.expressions[1], seq.expressions[0].id);
  });

  it('keeps static field calls out of qualified instance initialization', () => {
    const result = creation('this.new Inner() { static int n = counter(); { sink(this, n); } }');
    assert.ok(!JSON.stringify(result).includes('"counter"'), 'static field evaluated per instance');
    if (result.type === 'Sequence') {
      assert.strictEqual(result.expressions[1].body[0].callee.name, 'sink');
    }
  });

  it('preserves parser diagnostics for a recovered qualified class body', () => {
    const src = 'class Demo { class Inner {} Object go() { return this.new Inner() { { enum E {A} } }; } }';
    const options = { sourcefile: 'Demo.java', tolerant: true };
    assert.doesNotThrow(() => {
      const tree = parseJava(src, options);
      assert.ok(tree.errors.length);
      assert.ok(JSON.stringify(tree).includes('"NewExpression"'));
    });
    const { ParserError } = require('../src/frontend/java/parser');
    assert.throws(() => parseJava(src, { ...options, tolerant: false }), ParserError);
  });
});
