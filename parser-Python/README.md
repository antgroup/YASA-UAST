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
npm run generate-python-asttype
```

生成文件位置：
```bash
parser-Python/uast/asttype_generated.py
```

解析项目目录：
```bash
python3 -m uast.builder --rootDir /path/to/project --output ./output -j16 -v
```

### 预览项目输入和排除目录

先预览，再使用相同的筛选条件执行解析：

```bash
python3 -m uast.builder --rootDir ./project --exclude-dir generated --exclude-dir build --list-files
python3 -m uast.builder --rootDir ./project --exclude-dir generated --exclude-dir build --output ./out
```

`--list-files` 只输出按路径排序的 JSON 数组，路径相对于项目根目录，分隔符为 `/`。它不会解析源码、启动工作进程或写入输出目录。没有匹配文件时输出 `[]`。

`--exclude-dir` 可重复指定，在任意层级精确匹配子目录名，区分大小写。例如 `generated` 不会匹配 `generated_old`。只接受目录名，不展开通配符。原有的 `.venv`、`vendor`、`node_modules` 和 `site-packages` 排除规则始终生效。两个选项都仅用于项目模式。

### 单文件模式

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
