package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"uast4go/uast"
)

// The module builder moves a method under its receiver's class. Its location
// must still point to the original file, including byte columns after UTF-8.
func TestMethodSourceLocations(t *testing.T) {
	for _, tc := range []struct{ name, newline string }{{"LF", "\n"}, {"CRLF", "\r\n"}} {
		t.Run(tc.name, func(t *testing.T) {
			root := t.TempDir()
			write := func(name, content string) string {
				t.Helper()
				path := filepath.Join(root, name)
				if err := os.WriteFile(path, []byte(content), 0600); err != nil {
					t.Fatal(err)
				}
				return path
			}
			write("go.mod", "module example.org/library\n")
			owner := write("book.go", "package book\ntype 书 struct { 名称 string }\n")
			const signature = "func (b 书) 标题() string {"
			source := write("书名.go", strings.Join([]string{
				"package book", "", signature, "\treturn b.名称", "}", "",
			}, tc.newline))

			single := filepath.Join(root, "single.json")
			project := filepath.Join(root, "project.json")
			parseSingleFile(source, single)
			parseGoModule(root, project)

			type node struct {
				Type string
				Loc  uast.Location
				ID   struct {
					Name string
					Loc  uast.Location
				}
				Body json.RawMessage
			}
			readBody := func(output, filename string) []node {
				t.Helper()
				data, err := os.ReadFile(output)
				if err != nil {
					t.Fatal(err)
				}
				var tree struct {
					PackageInfo struct {
						Subs map[string]struct {
							Files map[string]struct{ Node node }
						}
					}
				}
				if err := json.Unmarshal(data, &tree); err != nil {
					t.Fatal(err)
				}
				unit := tree.PackageInfo.Subs["/"].Files[filename].Node
				var body []node
				if err := json.Unmarshal(unit.Body, &body); err != nil {
					t.Fatalf("%s in %s: %v", filename, output, err)
				}
				return body
			}

			var members []node
			for _, decl := range readBody(project, owner) {
				if decl.Type == "ClassDefinition" && decl.ID.Name == "书" {
					if err := json.Unmarshal(decl.Body, &members); err != nil {
						t.Fatal(err)
					}
				}
			}
			start := strings.Index(signature, "标题") + 1
			for mode, decls := range map[string][]node{"single": readBody(single, source), "module": members} {
				found := 0
				for _, method := range decls {
					if method.Type != "FunctionDefinition" || method.ID.Name != "标题" {
						continue
					}
					found++
					if method.Loc.SourceFile != source || method.Loc.Start != (uast.Position{Line: 3, Column: 1}) ||
						method.Loc.End != (uast.Position{Line: 5, Column: 2}) {
						t.Errorf("%s: method location = %+v", mode, method.Loc)
					}
					id := method.ID.Loc
					if id.SourceFile != source || id.Start != (uast.Position{Line: 3, Column: start}) ||
						id.End != (uast.Position{Line: 3, Column: start + len("标题")}) {
						t.Errorf("%s: name location = %+v", mode, id)
					}
				}
				if found != 1 {
					t.Errorf("%s: found %d methods named 标题, want 1", mode, found)
				}
			}
		})
	}
}
