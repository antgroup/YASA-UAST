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

func TestStructFieldTags(t *testing.T) {
	const src = `package demo
type Base struct{}
type Record struct {
	*Base ` + "`json:\"base,omitempty\" xml:\"base\"`" + `
	X, Y int "json:\"-\""
	Name string "json:\"display_name\""
	_ byte "free form"
	Empty string ""
	Plain int
}`
	fset := token.NewFileSet()
	file, err := parser.ParseFile(fset, "tags.go", src, 0)
	if err != nil {
		t.Fatal(err)
	}
	pkg := &ast.Package{Name: "demo", Files: map[string]*ast.File{"tags.go": file}}
	files := buildPackage("demo", map[string]*ast.Package{"/": pkg}, fset).Subs["/"].Files
	unit := files["tags.go"].Node.(*uast.CompileUnit)
	var fields []uast.Instruction
	for _, stmt := range unit.Body {
		if class, ok := stmt.(*uast.ClassDefinition); ok && class.Id.Name == "Record" {
			fields = class.Body
		}
	}

	// Check the exported JSON, including omission rather than null on untagged fields.
	data, err := json.Marshal(fields)
	if err != nil {
		t.Fatal(err)
	}
	var nodes []struct {
		Type string
		ID   struct{ Name string }
		Meta map[string]any `json:"_meta"`
	}
	if err := json.Unmarshal(data, &nodes); err != nil {
		t.Fatal(err)
	}
	want := []struct {
		name string
		tag  any
	}{
		{"Base", `json:"base,omitempty" xml:"base"`},
		{"X", `json:"-"`},
		{"Y", `json:"-"`},
		{"Name", `json:"display_name"`},
		{"_", "free form"},
		{"Empty", ""},
		{"Plain", nil},
	}
	// Embedded fields have a separate SpreadElement that shares their identifier.
	if len(nodes) != len(want)+1 || nodes[0].Type != "SpreadElement" {
		t.Fatalf("expected one spread and seven field declarations, got %v", nodes)
	}
	for i, node := range nodes[1:] {
		if node.Type != "VariableDeclaration" || node.ID.Name != want[i].name {
			t.Errorf("field %d: got %s %q, want declaration of %q", i, node.Type, node.ID.Name, want[i].name)
		}
		got, present := node.Meta["goStructTag"]
		if present != (want[i].tag != nil) || got != want[i].tag {
			t.Errorf("field %q: tag = %#v (present %t), want %#v", node.ID.Name, got, present, want[i].tag)
		}
	}
	if count := bytes.Count(data, []byte(`"goStructTag":`)); count != 6 {
		t.Errorf("got %d tags, want exactly one per tagged declaration (6)", count)
	}
}
