# Go 多文件解析实战

`Book` 在 `book.go` 里声明，`Title` 方法写在 `title.go` 里。为什么解析整个项目后，在 `title.go` 的顶层找不到 `Title`？

项目模式能看到同一个包中的 `Book` 声明，因此把方法放在 `Book` 的成员列表里。单独解析 `title.go` 时，方法留在文件顶层。下面用同一份源码核对这两种结果，再从 `main.go` 找到调用点。

## 生成两份 UAST

准备 Go 1.22 或与 `parser-Go/go.mod` 兼容的工具链，以及 Python 3（只用标准库）。首次构建解析器可能需要下载 Go 依赖。

这两段命令使用 Bash。在 Linux 或 macOS 上打开 Bash，Windows 用户可在 WSL 的 Linux 发行版中使用 Bash 和其中安装的 Go、Python。请从 YASA-UAST 仓库根目录开始，在同一个终端依次运行两段命令，第二段会用到第一段的 `$demo`。

```bash
cd parser-Go
demo=$(mktemp -d)
mkdir -p "$demo/library/book"
cat > "$demo/library/go.mod" <<'EOF'
module example.org/library

go 1.22
EOF
cat > "$demo/library/book/book.go" <<'EOF'
package book

type Book struct { Name string }
EOF
cat > "$demo/library/book/title.go" <<'EOF'
package book

func (b Book) Title() string { return b.Name }
EOF
cat > "$demo/library/main.go" <<'EOF'
package main

import (
    "fmt"
    "example.org/library/book"
)

func main() {
    b := book.Book{Name: "UAST"}
    fmt.Println(b.Title())
}
EOF
(cd "$demo/library" && go run .)
go run . -rootDir "$demo/library" -output "$demo/project.json"
go run . -single -rootDir "$demo/library/book/title.go" -output "$demo/single.json"
```

示例程序会打印 `UAST`。两份 JSON 都在 `$demo` 目录中。项目模式的 `-rootDir` 指向模块目录，开启 `-single` 后同一个参数指向源文件。请使用不同的 `-output` 文件名，避免覆盖第一次的输出。

## 定位方法和调用点

从 `packageInfo.subs["/"]` 进入根目录。项目模式下，`book` 目录位于 `subs["book"]`。单文件模式下，`title.go` 直接位于根目录的 `files` 中。两份结果中 `files` 的键都包含目录路径，所以脚本会用 `$demo` 拼出 `library/book/title.go` 的完整路径。

脚本分别列出两种模式下 `title.go` 的顶层 `FunctionDefinition` 名称，并用方法的 `_meta.ReceiveCls` 核对接收者类型。`top-level []` 只表示文件顶层没有函数或方法，文件中仍有包声明。

```bash
python3 - "$demo" <<'PY'
import json
import sys
from pathlib import Path

demo = Path(sys.argv[1])

def read_root(filename):
    data = json.loads((demo / filename).read_text(encoding="utf-8"))
    return data["packageInfo"]["subs"]["/"]

def body(directory, path):
    return directory["files"][str(demo / "library" / path)]["node"]["body"]

def named(nodes, kind, name):
    return next(n for n in nodes if n["type"] == kind and n["id"]["name"] == name)

def top_level_functions(nodes):
    return [n["id"]["name"] for n in nodes if n["type"] == "FunctionDefinition"]

def show_method(label, method):
    loc = method["loc"]
    print(label, Path(loc["sourcefile"]).name, loc["start"]["line"],
          "_meta.ReceiveCls", method["_meta"]["ReceiveCls"])

root = read_root("project.json")
package = root["subs"]["book"]
print("project title.go top-level", top_level_functions(body(package, "book/title.go")))
book = named(body(package, "book/book.go"), "ClassDefinition", "Book")
method = named(book["body"], "FunctionDefinition", "Title")
show_method(book["id"]["name"] + "." + method["id"]["name"], method)

main = named(body(root, "main.go"), "FunctionDefinition", "main")
outer = next(n for n in main["body"]["body"] if n["type"] == "CallExpression")
call = outer["arguments"][0]
callee = call["callee"]
print(callee["object"]["name"] + "." + callee["property"]["name"],
      Path(call["loc"]["sourcefile"]).name, call["loc"]["start"]["line"])

single = read_root("single.json")
title_body = body(single, "book/title.go")
print("single title.go top-level", top_level_functions(title_body))
method = named(title_body, "FunctionDefinition", "Title")
show_method("single " + method["id"]["name"], method)
PY
```

两段命令的标准输出合在一起应为以下六行。第一行来自示例程序，后五行来自 Python 脚本。

```text
UAST
project title.go top-level []
Book.Title title.go 3 _meta.ReceiveCls Book
b.Title main.go 10
single title.go top-level ['Title']
single Title title.go 3 _meta.ReceiveCls Book
```

| 输出 | 在树中的位置 | 说明 |
|---|---|---|
| `Book.Title` | `book/book.go` 的 `ClassDefinition.body` | 按接收者找到方法。跳转到源码时用方法自己的 `loc.sourcefile` 和 `loc.start.line`，可以定位到 `book/title.go` 第 3 行。 |
| `b.Title` | `main.go` 中 `fmt.Println` 的第一个参数 | 内层调用的 `callee` 是 `MemberAccess`，记录了对象 `b` 和属性 `Title`。仅凭名字相同无法确定目标方法。 |
| `single Title` | 单独解析 `book/title.go` 得到的 `CompileUnit.body` | 方法留在文件顶层。解析器仍能从 `func (b Book)` 读出接收者类型，所以两份结果的 `_meta.ReceiveCls` 都是 `Book`。 |

这段读取脚本专门针对上面的三份源码。处理其他项目时，要逐层访问子目录和嵌套表达式。若调用通过接口分派，或者跨进程发起，还需要结合具体的类型或协议来判断目标。
