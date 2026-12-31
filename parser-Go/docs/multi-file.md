# Go 多文件解析实战

一个 Go 方法可以和接收者类型分开写在两个文件里。要在 UAST 中找到它，应该查哪个文件？

下面用三个文件组成一个模块。运行示例后，你会看到项目模式把方法挂到类型下面，方法的源码位置仍指向原来的文件。还能在调用方看到接收者和方法名。要进一步确认运行时调用了哪个实现，还需要类型信息和调用关系分析。

## 生成两份 UAST

准备 Go 1.22 或仓库 `go.mod` 指定的兼容工具链，以及 Python 3。以下命令适用于 Bash。从仓库根目录开始，在同一个终端中依次运行。首次构建解析器可能需要下载 Go 依赖。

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

从 `packageInfo.subs["/"]` 进入项目根目录。每一层的 `subs` 按子目录名索引，`files` 使用带路径的文件名。本例传入绝对路径，因此查询时也使用绝对路径。每个文件的 `node` 是编译单元，`body` 中包含顶层声明。

```bash
python3 - "$demo" <<'PY'
import json
import sys
from pathlib import Path

demo = Path(sys.argv[1])

def read_root(filename):
    data = json.loads((demo / filename).read_text())
    return data["packageInfo"]["subs"]["/"]

def body(directory, path):
    return directory["files"][str(demo / "library" / path)]["node"]["body"]

def named(nodes, kind, name):
    return next(n for n in nodes if n["type"] == kind and n["id"]["name"] == name)

root = read_root("project.json")
book = named(body(root["subs"]["book"], "book/book.go"), "ClassDefinition", "Book")
method = named(book["body"], "FunctionDefinition", "Title")
loc = method["loc"]
print("Book.Title", Path(loc["sourcefile"]).name, loc["start"]["line"])

main = named(body(root, "main.go"), "FunctionDefinition", "main")
outer = next(n for n in main["body"]["body"] if n["type"] == "CallExpression")
call = outer["arguments"][0]
callee = call["callee"]
print(callee["object"]["name"] + "." + callee["property"]["name"],
      Path(call["loc"]["sourcefile"]).name, call["loc"]["start"]["line"])

single = read_root("single.json")
method = named(body(single, "book/title.go"), "FunctionDefinition", "Title")
print("single", method["id"]["name"])
PY
```

预期输出为

```text
Book.Title title.go 3
b.Title main.go 10
single Title
```

| 输出 | 在树中的位置 | 说明 |
|---|---|---|
| `Book.Title` | `book/book.go` 的 `ClassDefinition.body` | 按接收者找到方法。跳转到源码时用方法自己的 `loc.sourcefile` 和 `loc.start.line`，可以定位到 `book/title.go` 第 3 行。 |
| `b.Title` | `main.go` 中 `fmt.Println` 的第一个参数 | 内层调用的 `callee` 是 `MemberAccess`，记录了对象 `b` 和属性 `Title`。仅凭名字相同无法确定目标方法。 |
| `single Title` | 单独解析 `book/title.go` 得到的 `CompileUnit.body` | 输入里没有 `Book` 的类型声明，方法留在文件顶层。 |

这段读取脚本专门针对上面的三份源码。处理其他项目时，要逐层访问子目录和嵌套表达式。若调用通过接口分派，或者跨进程发起，还需要结合具体的类型或协议来判断目标。
