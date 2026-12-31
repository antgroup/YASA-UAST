package main

import (
	"bytes"
	"encoding/json"
	"go/ast"
	"go/parser"
	"go/token"
	"testing"

	"uast4go/uast"
)

func TestTypeParameters(t *testing.T) {
	const src = `package demo
import "cmp"
type Pair[K, V any] struct{}
type View[U comparable] []U
type Plain struct{}
func Transform[E cmp.Ordered, S ~[]E, N ~int | ~string, P Pair[E, N], V View[E]](values S) {}
func (p Pair[A, B]) Values() {}
func Ordinary(x int) {}
`
	fset := token.NewFileSet()
	file, err := parser.ParseFile(fset, "types.go", src, 0)
	if err != nil {
		t.Fatal(err)
	}
	pkg := &ast.Package{Name: "demo", Files: map[string]*ast.File{"types.go": file}}
	files := buildPackage("demo", map[string]*ast.Package{"/": pkg}, fset).Subs["/"].Files
	data, err := json.Marshal(files["types.go"].Node.(*uast.CompileUnit).Body)
	if err != nil {
		t.Fatal(err)
	}

	// Check the wire format, including omission on ordinary declarations and
	// methods whose receiver uses type arguments.
	type bound struct {
		Type          string
		ID            uast.Identifier
		Scope         *bound
		TypeArguments []bound
		Meta          struct{ GoConstraint string } `json:"_meta"`
	}
	type parameter struct {
		ID     uast.Identifier
		Bounds []bound
	}
	var declarations []struct {
		ID         struct{ Name string }
		Parameters []struct{ ID struct{ Name string } }
		Meta       struct{ TypeParameters []parameter } `json:"_meta"`
	}
	if err := json.Unmarshal(data, &declarations); err != nil {
		t.Fatal(err)
	}
	if got := bytes.Count(data, []byte(`"typeParameters":`)); got != 3 {
		t.Fatalf("got %d type parameter lists, want only Pair, View and Transform", got)
	}
	params := make(map[string][]parameter)
	for _, decl := range declarations {
		params[decl.ID.Name] = decl.Meta.TypeParameters
		if decl.ID.Name == "Transform" && (len(decl.Parameters) != 1 || decl.Parameters[0].ID.Name != "values") {
			t.Errorf("unexpected value parameters: %v", decl.Parameters)
		}
	}
	for name, names := range map[string][]string{
		"Pair":      {"K", "V"},
		"View":      {"U"},
		"Transform": {"E", "S", "N", "P", "V"},
	} {
		if len(params[name]) != len(names) {
			t.Fatalf("%s: got %d type parameters, want %d", name, len(params[name]), len(names))
		}
		for i, p := range params[name] {
			if p.ID.Type != "Identifier" || p.ID.Name != names[i] || p.ID.Loc == nil || len(p.Bounds) != 1 {
				t.Fatalf("%s parameter %d: expected identifier %q with a location and one bound, got %+v", name, i, names[i], p)
			}
		}
	}

	group := file.Decls[1].(*ast.GenDecl).Specs[0].(*ast.TypeSpec).TypeParams.List[0]
	for i, p := range params["Pair"] {
		start, end := fset.Position(group.Names[i].Pos()), fset.Position(group.Names[i].End())
		loc := p.ID.Loc
		if loc.SourceFile != start.Filename || loc.Start.Line != start.Line || loc.Start.Column != start.Column ||
			loc.End.Line != end.Line || loc.End.Column != end.Column || p.Bounds[0].ID.Name != "any" {
			t.Errorf("grouped parameter %s: got location %+v and bound %+v", p.ID.Name, loc, p.Bounds[0])
		}
	}
	fn := params["Transform"]
	if b := fn[0].Bounds[0]; b.Type != "ScopedType" || b.Scope == nil || b.Scope.ID.Name != "cmp" || b.ID.Name != "Ordered" {
		t.Errorf("qualified constraint = %+v", b)
	}
	for i, want := range []string{"~[]E", "~int | ~string"} {
		if b := fn[i+1].Bounds[0]; b.Type != "DynamicType" || b.Meta.GoConstraint != want {
			t.Errorf("constraint = %+v, want %q", b, want)
		}
	}
	if b := fn[3].Bounds[0]; b.ID.Name != "Pair" || len(b.TypeArguments) != 2 || b.TypeArguments[0].ID.Name != "E" || b.TypeArguments[1].ID.Name != "N" {
		t.Errorf("two-argument constraint = %+v", b)
	}
	if b := fn[4].Bounds[0]; b.ID.Name != "View" || len(b.TypeArguments) != 1 || b.TypeArguments[0].ID.Name != "E" {
		t.Errorf("single-argument constraint = %+v", b)
	}
}
