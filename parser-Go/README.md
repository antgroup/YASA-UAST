# uast4go - UAST Go Parser

uast4go 是 YASA 项目的 Go 语言解析器，用于提取代码的统一抽象语法树（UAST）

## 构建二进制（支持多平台）

你可以使用 Go 原生命令构建适用于不同操作系统的可执行文件。

### 支持的平台

| OS      | Arch    | 输出文件名               |
|---------|---------|--------------------------|
| Linux   | amd64   | uast4go-linux-amd64     |
| macOS   | amd64   | uast4go-mac-amd64       |
| macOS   | arm64   | uast4go-mac-arm64       |

在 `parser-Go/` 目录下运行以下命令。与发布流水线一致，显式指定目标系统和架构，并禁用 cgo。仅修改输出文件名不会改变 Go 的默认编译目标。

```sh
mkdir -p dist
```

---

### 1. 构建 Linux 二进制（amd64）

```sh
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -o dist/uast4go-linux-amd64 .
```

---

### 2. 构建 macOS 二进制（Intel）

```sh
CGO_ENABLED=0 GOOS=darwin GOARCH=amd64 go build -o dist/uast4go-mac-amd64 .
```

---

### 3. 构建 macOS 二进制（Apple Silicon / M1/M2）

```sh
CGO_ENABLED=0 GOOS=darwin GOARCH=arm64 go build -o dist/uast4go-mac-arm64 .
```

---

### 验证目标平台

使用 Go 查看产物的构建信息，无需在本机运行目标程序。例如，Intel 版本的输出中应包含 `GOOS=darwin` 和 `GOARCH=amd64`。

```sh
go version -m dist/uast4go-mac-amd64
```

---

### CI/CD 集成

GitHub Actions 流水线会自动构建并发布以下文件：
- uast4go-linux-amd64
- uast4go-mac-amd64
- uast4go-mac-arm64

详细流程见：.github/workflows/release.yml
