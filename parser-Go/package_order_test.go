package main

import (
	"encoding/json"
	"go/ast"
	"go/parser"
	"go/token"
	"slices"
	"testing"

	"uast4go/uast"
)

func TestPackageFileOrder(t *testing.T) {
	fset := token.NewFileSet()
	files := make(map[string]*ast.File)
	for name, code := range map[string]string{
		"item.go": "type Item struct { Name string }",
		"a.go":    "func (Item) Z() Item { return Item{Name: \"z\"} }; func (Item) A() {}",
		"b.go":    "func (Item) B() Item { return Item{Name: \"b\"} }",
		"c.go":    "func (Item) C() {}",
	} {
		file, err := parser.ParseFile(fset, name, "package demo\n"+code, 0)
		if err != nil {
			t.Fatal(err)
		}
		files[name] = file
	}

	var first string
	for _, order := range [][]string{
		{"c.go", "item.go", "b.go", "a.go"},
		{"a.go", "b.go", "c.go", "item.go"},
	} {
		pkg := &ast.Package{Name: "demo", Files: make(map[string]*ast.File)}
		for _, name := range order {
			pkg.Files[name] = files[name]
		}
		tree := buildPackage("demo", map[string]*ast.Package{"/": pkg}, fset)
		unit := tree.Subs["/"].Files["item.go"].Node.(*uast.CompileUnit)
		var methods []string
		for _, decl := range unit.Body {
			if c, ok := decl.(*uast.ClassDefinition); ok {
				for _, member := range c.Body {
					if f, ok := member.(*uast.FunctionDefinition); ok {
						methods = append(methods, f.Id.(*uast.Identifier).Name)
					}
				}
			}
		}
		// Files are ordered by path, declarations within each file by source.
		if want := []string{"Z", "A", "B", "C"}; !slices.Equal(methods, want) {
			t.Fatalf("method order = %v, want %v", methods, want)
		}
		data, err := json.Marshal(tree)
		if err != nil {
			t.Fatal(err)
		}
		if first != "" && string(data) != first {
			t.Fatal("changing the file insertion order changed the UAST")
		}
		first = string(data)
	}
}
