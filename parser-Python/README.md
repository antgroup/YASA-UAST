## 构建

### 安装依赖
```bash
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

### 使用示例

先从 spec 生成 Python 结构约束层：
```bash
cd ../specification
npm run build
npm run generate-python-asttype
cd ../parser-Python
```

生成文件位置：
```bash
parser-Python/uast/asttype_generated.py
```

如需先检查本地改动，在已安装依赖的 `specification/` 目录重新构建规范后使用只读模式：

```bash
npm run build
npm run generate-python-asttype -- --check
npm run --silent generate-python-asttype -- --stdout
```

`--check` 比较当前编译结果与仓库中的 Python 类型文件，忽略 CRLF 和 LF 的区别。一致返回 0，文件缺失或内容不同返回 1，参数或运行错误返回 2。`--stdout` 仅输出生成的 Python 源码。两种模式都不会创建或修改目标文件。

解析项目目录：
```bash
python3 -m uast.builder --rootDir /path/to/project --output ./output -j16 -v
```

解析单文件：
```bash
python3 -m uast.builder --rootDir /path/to/file.py --output ./output.json --singleFileParse True -v
```

### 打包为可执行文件（可选）

使用命令行：
```bash
python -m venv .venv
source .venv/bin/activate
pip install pyinstaller
pip install -r requirements.txt
pyinstaller --onefile --paths .venv/lib/python3.13/site-packages ./uast/builder.py
```

使用现有的 spec 文件：
```bash
pip install pyinstaller
pyinstaller builder.spec
```

打包后的使用示例：
```bash
./dist/builder --rootDir="/path/to/project" --singleFileParse=False --output="/path/to/output"
```
