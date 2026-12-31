package main

import (
	"go/token"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"uast4go/uast"
)

func TestExternalTestPackage(t *testing.T) {
	root := t.TempDir()
	sources := map[string]string{
		"item.go":          "package demo; type Item struct{}",
		"value.go":         "package demo; func (Item) Value() int { return 1 }",
		"internal_test.go": "package demo; func (Item) helper() {}",
		"external_test.go": "package demo_test; type Item struct{}; func (Item) External() {}",
	}
	for name, src := range sources {
		if err := os.WriteFile(filepath.Join(root, name), []byte(src), 0600); err != nil {
			t.Fatal(err)
		}
	}

	fset := token.NewFileSet()
	packages, err := preparePackage("example.org/demo", root, fset)
	if err != nil {
		t.Fatal(err)
	}
	dir := buildPackage("example.org/demo", packages, fset).Subs["/"]
	if dir == nil || len(dir.Files) != len(sources) {
		t.Fatal("expected all four source files in the same output directory")
	}
	for name := range sources {
		want := "demo"
		if name == "external_test.go" {
			want = "demo_test"
		}
		file := dir.Files[filepath.Join(root, name)]
		if file == nil || file.PackageName != want {
			t.Errorf("expected %s in package %s", name, want)
		}
	}

	for name, want := range map[string][]string{
		"item.go":          {"Value", "helper"},
		"external_test.go": {"External"},
	} {
		file := dir.Files[filepath.Join(root, name)]
		if file == nil {
			continue
		}
		var methods []string
		for _, stmt := range file.Node.(*uast.CompileUnit).Body {
			if class, ok := stmt.(*uast.ClassDefinition); ok && class.Id.Name == "Item" {
				for _, member := range class.Body {
					if fn, ok := member.(*uast.FunctionDefinition); ok {
						methods = append(methods, fn.Id.(*uast.Identifier).Name)
					}
				}
			}
		}
		slices.Sort(methods)
		if !slices.Equal(methods, want) {
			t.Errorf("%s: Item methods = %v, want %v", name, methods, want)
		}
	}
}
