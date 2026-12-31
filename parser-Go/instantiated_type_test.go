package main

import (
	"encoding/json"
	"go/ast"
	"go/parser"
	"go/token"
	"testing"

	"uast4go/uast"
)

func TestInstantiatedTypes(t *testing.T) {
	const source = `package demo
import "example.org/model"
type Box[T any] struct { Value T }
type Alias = Box[int]
type Record struct {
	Field model.Pair[string, Box[int]]
	Buffer [len(items[0])]Box[string]
}
var items [2][3]int
type Pointer = *Box[int]
var current Box[int]
var pointer *Box[int]
var concrete = Box[int]{Value: 1}
func Read(input *Box[model.Key], more ...Box[int]) map[string][]model.Pair[int, *Box[string]] {
	_ = items[0]
	return nil
}`
	fs := token.NewFileSet()
	file, err := parser.ParseFile(fs, "types.go", source, 0)
	if err != nil {
		t.Fatal(err)
	}
	pkg := &ast.Package{Name: "demo", Files: map[string]*ast.File{"types.go": file}}
	unit := buildPackage("demo", map[string]*ast.Package{"/": pkg}, fs).Subs["/"].Files["types.go"].Node
	data, err := json.Marshal(unit)
	if err != nil {
		t.Fatal(err)
	}

	// Read the serialized tree, including the location of each nested name.
	type nameNode struct {
		Name string
		Loc  *uast.Location
	}
	type node struct {
		Type                                     string
		ID                                       *nameNode
		Scope, Element, ValueType, VarType, Size *node
		TypeArguments, Body, Supers, Arguments   []*node
		Loc                                      *uast.Location
	}
	var declarations struct{ Body []json.RawMessage }
	if err := json.Unmarshal(data, &declarations); err != nil {
		t.Fatal(err)
	}
	decls := make(map[string]json.RawMessage)
	for _, raw := range declarations.Body {
		var header struct{ ID *nameNode }
		if err := json.Unmarshal(raw, &header); err != nil {
			t.Fatal(err)
		}
		if header.ID != nil {
			decls[header.ID.Name] = raw
		}
	}
	decode := func(t *testing.T, name string, out any) {
		t.Helper()
		if err := json.Unmarshal(decls[name], out); err != nil {
			t.Fatalf("decoding %s: %v", name, err)
		}
	}
	check := func(t *testing.T, n *node, name string, count int) {
		t.Helper()
		if n == nil || n.Type != "ScopedType" || n.ID == nil || n.ID.Name != name || len(n.TypeArguments) != count {
			t.Fatalf("expected ScopedType %s with %d arguments, got %+v", name, count, n)
		}
	}
	t.Run("field and locations", func(t *testing.T) {
		var record node
		decode(t, "Record", &record)
		pair := record.Body[0].VarType
		check(t, pair, "Pair", 2)
		check(t, pair.Scope, "model", 0)
		check(t, pair.TypeArguments[0], "string", 0)
		box := pair.TypeArguments[1]
		check(t, box, "Box", 1)
		check(t, box.TypeArguments[0], "int", 0)
		expr := file.Decls[3].(*ast.GenDecl).Specs[0].(*ast.TypeSpec).Type.(*ast.StructType).Fields.List[0].Type.(*ast.IndexListExpr)
		want := expr.Indices[1].(*ast.IndexExpr)
		for loc, original := range map[*uast.Location]ast.Node{pair.Loc: expr, pair.ID.Loc: expr.X.(*ast.SelectorExpr).Sel, box.Loc: want, box.ID.Loc: want.X} {
			start, end := fs.Position(original.Pos()), fs.Position(original.End())
			if loc == nil || loc.SourceFile != start.Filename || loc.Start.Line != start.Line || loc.Start.Column != start.Column ||
				loc.End.Line != end.Line || loc.End.Column != end.Column {
				t.Fatalf("got %+v, want %s through %s", loc, start, end)
			}
		}
	})
	t.Run("alias and variable", func(t *testing.T) {
		var alias, current node
		decode(t, "Alias", &alias)
		decode(t, "current", &current)
		if len(alias.Supers) != 1 {
			t.Fatalf("alias lost its target: %+v", alias.Supers)
		}
		check(t, alias.Supers[0], "Box", 1)
		decode(t, "Pointer", &alias)
		if len(alias.Supers) != 1 || alias.Supers[0].Type != "PointerType" {
			t.Fatalf("pointer alias lost its target: %+v", alias.Supers)
		}
		check(t, alias.Supers[0].Element, "Box", 1)
		check(t, current.VarType, "Box", 1)
		var pointer, concrete node
		decode(t, "pointer", &pointer)
		check(t, pointer.VarType.Element, "Box", 1)
		decode(t, "concrete", &concrete)
		check(t, concrete.VarType, "Box", 1)
	})
	t.Run("parameters and result", func(t *testing.T) {
		var read struct {
			Parameters []*node
			ReturnType *node
		}
		decode(t, "Read", &read)
		if len(read.Parameters) != 2 || read.Parameters[0].VarType.Type != "PointerType" {
			t.Fatal("missing pointer parameter")
		}
		box := read.Parameters[0].VarType.Element
		check(t, box, "Box", 1)
		check(t, box.TypeArguments[0], "Key", 0)
		check(t, box.TypeArguments[0].Scope, "model", 0)
		check(t, read.Parameters[1].VarType, "Box", 1)
		pair := read.ReturnType.ValueType.Element
		check(t, pair, "Pair", 2)
		check(t, pair.TypeArguments[1].Element, "Box", 1)
	})
	t.Run("index expressions stay computed", func(t *testing.T) {
		var record node
		decode(t, "Record", &record)
		buffer := record.Body[1].VarType
		check(t, buffer.Element, "Box", 1)
		if buffer.Size.Arguments[0].Type != "MemberAccess" {
			t.Fatalf("array length index: %+v", buffer.Size)
		}
		var read struct {
			Body struct {
				Body []struct {
					Right struct {
						Type     string
						Computed bool
					}
				}
			}
		}
		decode(t, "Read", &read)
		index := read.Body.Body[0].Right
		if index.Type != "MemberAccess" || !index.Computed {
			t.Fatalf("ordinary index: %+v", index)
		}
	})
}
