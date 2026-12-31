package main

import (
	"go/ast"
	"go/parser"
	"go/token"
	"testing"

	"uast4go/uast"
)

func TestInterfaceEmbedding(t *testing.T) {
	const src = `package demo
import "io"
type Reader[T any] interface { Read() T }
type Codec[K, V any] interface { Encode(K) V }
type Service interface {
    io.Closer
    Reader[int]
    Flush()
    Codec[string, int]
}
type Filter interface { ~int | ~int64 }
type Number interface { ~int }`
	const filename = "service.go"
	fset := token.NewFileSet()
	file, err := parser.ParseFile(fset, filename, src, 0)
	if err != nil {
		t.Fatal(err)
	}
	pkgs := map[string]*ast.Package{
		"/": {Name: "demo", Files: map[string]*ast.File{filename: file}},
	}
	tree := buildPackage("demo", pkgs, fset)
	unit := tree.Subs["/"].Files[filename].Node.(*uast.CompileUnit)
	classes := make(map[string]*uast.ClassDefinition)
	for _, stmt := range unit.Body {
		if class, ok := stmt.(*uast.ClassDefinition); ok {
			classes[class.Id.Name] = class
		}
	}

	service := classes["Service"]
	if service == nil || !service.Meta.IsInterface || len(service.Supers) != 3 {
		t.Fatal("expected three named interface embeddings")
	}
	if len(service.Body) != 1 || service.Body[0].(*uast.FuncType).Id.Name != "Flush" {
		t.Fatal("only explicitly declared methods belong in the body")
	}
	closer := service.Supers[0].(*uast.MemberAccess)
	if closer.Computed || closer.Object.(*uast.Identifier).Name != "io" ||
		closer.Property.(*uast.Identifier).Name != "Closer" || closer.Loc.Start.Line != 6 {
		t.Fatalf("lost the qualified name or location: %+v", closer)
	}
	reader := service.Supers[1].(*uast.MemberAccess)
	if !reader.Computed || reader.Object.(*uast.Identifier).Name != "Reader" ||
		reader.Property.(*uast.Identifier).Name != "int" {
		t.Fatalf("lost the type argument: %+v", reader)
	}
	codec := service.Supers[2].(*uast.MemberAccess)
	args := codec.Property.(*uast.Sequence).Expressions
	if !codec.Computed || codec.Object.(*uast.Identifier).Name != "Codec" || len(args) != 2 ||
		args[0].(*uast.Identifier).Name != "string" || args[1].(*uast.Identifier).Name != "int" {
		t.Fatalf("lost the type argument list: %+v", codec)
	}
	for _, name := range []string{"Filter", "Number"} {
		if classes[name] == nil || len(classes[name].Supers) != 0 {
			t.Errorf("%s: type-set terms should not become supers", name)
		}
	}
}
