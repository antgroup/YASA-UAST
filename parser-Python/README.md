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

解析单文件：
```bash
python3 -m uast.builder --rootDir /path/to/file.py --output ./output.json --singleFileParse True -v
```

### 命令行退出状态

处理成功（包括空项目）返回 0。路径无效、写入失败或文件解析失败时返回非零状态。项目模式会先处理完其余文件，保留成功的输出，再返回失败状态。

运行 `python test/test_cli_status.py` 验证单文件和项目模式的退出状态。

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
