package main

import (
	"go/ast"
	"go/parser"
	"go/token"
	"testing"

	"uast4go/uast"
)

func TestGenericReceiverNames(t *testing.T) {
	fset := token.NewFileSet()
	pkg := &ast.Package{Name: "demo", Files: make(map[string]*ast.File)}
	for name, src := range map[string]string{
		"types.go": `package demo
import "example.org/lib"
type Box[T any] struct { item T }
type Pair[K, V any] struct {}
type Holder struct { Box[int]; *Pair[string, int]; lib.List[int] }`,
		"methods.go": `package demo
func (b Box[T]) Get() T { return b.item }
func (p *Pair[K, V]) Reset() {}
func (b (Box[T])) Size() int { return 1 }
func (Box[T]) Empty() bool { return false }
func Make() {}`,
	} {
		file, err := parser.ParseFile(fset, name, src, 0)
		if err != nil {
			t.Fatal(err)
		}
		pkg.Files[name] = file
	}

	files := buildPackage("demo", map[string]*ast.Package{"/": pkg}, fset).Subs["/"].Files
	methods := files["methods.go"].Node.(*uast.CompileUnit)
	if len(methods.Body) != 2 || methods.Body[1].(*uast.FunctionDefinition).Id.(*uast.Identifier).Name != "Make" {
		t.Error("expected only the package declaration and free function in methods.go")
	}
	owners := make(map[string]string)
	var embedded []string
	for _, stmt := range files["types.go"].Node.(*uast.CompileUnit).Body {
		class, ok := stmt.(*uast.ClassDefinition)
		if !ok {
			continue
		}
		for _, member := range class.Body {
			switch m := member.(type) {
			case *uast.FunctionDefinition:
				name := m.Id.(*uast.Identifier).Name
				owners[name] = class.Id.Name
				if m.Meta.ReceiveCls != class.Id.Name {
					t.Errorf("%s: receiveCls = %q, want %q", name, m.Meta.ReceiveCls, class.Id.Name)
				}
			case *uast.SpreadElement:
				embedded = append(embedded, m.Argument.(*uast.Identifier).Name)
			}
		}
	}
	if owners["Get"] != "Box" || owners["Size"] != "Box" || owners["Empty"] != "Box" || owners["Reset"] != "Pair" {
		t.Errorf("incorrect method owners: %v", owners)
	}
	if len(embedded) != 3 || embedded[0] != "Box" || embedded[1] != "Pair" || embedded[2] != "List" {
		t.Errorf("embedded field names = %q, want Box, Pair and List", embedded)
	}
}
