# Python UAST 回归用例

在 `parser-Python` 目录下执行 `python test/run_regression.py`。默认只比较输出，不修改基准。每个用例的 `source/` 与 `expected/` 按相对路径对应。空用例、解析失败以及缺少或多余的 JSON 都会使检查失败。

比较时忽略 JSON 对象的键顺序，区分布尔值与数字。发生差异时会给出首处变化的 JSON Pointer。例如 `/_meta/isAsync` 能定位到被误写为数字 0 的布尔字段。

`types/source/items.py` 用嵌套类型注解覆盖 MapType、ArrayType 和 PrimitiveType。三个节点的 `id` 都应为 Identifier 对象。

确认输出变化符合预期后，执行 `python test/run_regression.py --update`，再用 `git diff -- test/golden` 审阅差异。更新时将源码路径归一化为相对路径。如果删除了源码，请一并检查并删除对应的旧 JSON。脚本不会自动删除多余文件。

运行脚本自身的测试：

```sh
python -m unittest discover -s test -p 'test_regression_runner.py'
```
