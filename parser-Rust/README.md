# uast4rs

`uast4rs` 是 YASA-UAST 的 Rust 语言解析器，将 Rust 源码解析为 YASA 统一的 UAST JSON。

当前版本支持结构：

```text
CompileUnit + PackageDeclaration + fn/let/call/member
+ format!/println! 宏 + Command 链 + loc(codepoint) + _meta
```

## 安全约束

- 只读取源码文本；
- 项目模式可选执行只读的
  `cargo metadata --no-deps --format-version 1 --offline`；
- **不执行**目标项目的 `cargo build/check/run/test`、`build.rs`、proc-macro
  或任意目标代码；
- 只写 `--output` 指定路径（或 stdout），不向目标项目写 `target/` 或源码。

## 构建

```bash
export PATH="$HOME/.cargo/bin:$PATH"
cd parser-Rust
CARGO_TARGET_DIR=/tmp/rust-parser-target cargo test --offline
CARGO_TARGET_DIR=/tmp/rust-parser-target cargo build --release --offline
```

## CLI

```text
uast4rs --rootDir <dir|file.rs> --output <json>
        [--singleFileParse[=true|false]]
        [--metadata <cargo-metadata.json>]
        [--no-cargo-metadata]
        [-j <n>] [-v]
        [--version] [--help]
```

- `--rootDir <path>`：项目目录，或单文件模式下的 `.rs` 文件路径；支持 `--rootDir=...` 写法。
- `--output <path>`：输出 JSON 路径，`-` 表示写到 stdout；支持 `--output=...` 写法。
- `--singleFileParse[=true|false]`：单文件模式；也可以只写 `--singleFileParse`（默认为 true）。
  当 `--rootDir` 直接传文件路径时也会自动按单文件解析。
- `--metadata <json>`、`--no-cargo-metadata`：Cargo 项目元数据控制；默认只读执行
  `cargo metadata --no-deps --format-version 1 --offline`，失败或指定
  `--no-cargo-metadata` 时使用目录扫描 fallback。
- `-j/--parallel <n>`：并行 worker 数提示（当前仍是单线程解析）；接受 `-j4`、`-j 4`、
  `--parallel 4` 形式。
- `-v/--verbose`：向 stderr 输出解析进度信息，不改变 JSON 输出。
- 退出码：`0` 成功（项目模式单文件语法错误写入 `diagnostics` 并继续），`1`
  参数/IO/单文件解析失败。

## 输出契约

### 项目模式

`--rootDir <dir>` 输出：

```json
{
  "language": "rust",
  "uastVersion": "0.1.64",
  "moduleName": "...",
  "workspace": {},
  "crates": {},
  "packageInfo": {
    "files": {
      "/abs/path/main.rs": {
        "packageName": "...",
        "node": { "type": "CompileUnit" }
      }
    }
  },
  "diagnostics": []
}
```

- 文件路径均为绝对路径；
- 默认执行只读 `cargo metadata --no-deps --format-version 1 --offline`；
- 支持 `--metadata` 传入预生成 metadata；
- `--no-cargo-metadata` 或 metadata 不可用时使用最小目录扫描 fallback。

### 单文件模式

`--rootDir <file.rs> --singleFileParse` 直接输出单个 `CompileUnit`。

### 节点契约

- `CompileUnit`：`language:"rust"`、`languageVersion:"2021"`（单文件默认且
  `_meta.editionInferred=true`）、`uri: modulePath`、`version:"0.1.64"`；
  `_meta` 固定最小字段包括 `crateName/crateDisplayName/modulePath/moduleName/
  isCrateRoot/isModRs/isOrphan/edition/targetKinds/packageName/isSingle/
  editionInferred/columnUnit/rustSchemaVersion`（解析失败另含 `parseError:true`）。
- `PackageDeclaration`：使用 `packageName` 字段。
- `loc`：1-based Unicode code point 列，`end` 为排他位置；
  `CompileUnit._meta.columnUnit = "unicode_codepoint"`。
- 支持映射：
  - `fn`（简单参数/返回类型/`return`/尾表达式返回）、`let` 简单绑定、
    `VariableDeclaration`（参数 `variableParam=true`、`let` `isLet=true`）；
  - `Identifier`/路径嵌套 `MemberAccess`（`_meta.rustPath`/`pathSegments`）；
  - 普通/路径/方法 `CallExpression`（`rustPath`/`isPathCall`/`isMethodCall`/
    `rustMethod`）；
  - `format!`/`println!` 等宏还原为 `CallExpression`，`_meta` 含 `isMacro=true`、
    `macroPath`、`formatString`、`rawTokens`；格式串命名捕获生成
    `_meta.implicit=true` 的 `Identifier` 参数；
  - 最小 `use`（`VariableDeclaration` + `ImportExpression` + `isUse` 元数据）
    与内联/外联 `mod`（`ScopedStatement` + `isModule` 元数据）；
  - 基础类型映射：基础 `PrimitiveType`、`String`/泛型 `ScopedType`、
    `&T`/`*const T` `PointerType`、`Vec` `ArrayType`、`HashMap` `MapType`、
    元组 `TupleType`/`VoidType`、未知 `DynamicType`。
- 未支持的 Rust 语法降级为 `Noop`（`_meta.unsupported=true`），不影响其它项解析。

## 测试

`tests/parser_tests.rs` 包含以下覆盖：

1. 单文件模式输出 CompileUnit 与非 ASCII loc codepoint 精确列号；
2. 项目模式样例（`tests/fixtures/sample`）：
   - `PackageDeclaration.packageName`、`language:"rust"`、`_meta` 字段；
   - `format!` 参数与命名捕获、`println!`；
   - `Command::new().arg().arg().output()` 链；
   - `std::env::args().nth().unwrap_or_default()` 链；
   - 不生成 `target/`、不产生 unsupported Noop；
3. 临时项目默认 `cargo metadata --no-deps --offline` 模式；
4. `--metadata` 文件输入模式；
5. 语法错误文件隔离（diagnostics + 其它文件继续解析）；
6. 单文件最小 `use` / 内联 `mod` 映射；
7. `--singleFileParse=true`、`--rootDir=...`、`--output=...`、`-j2`、`-v`
   命令行参数。
