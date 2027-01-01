package uast

import (
	"go/ast"
	"go/parser"
	"go/token"
	"testing"
)

func TestMultiResultVar(t *testing.T) {
	const src = `package demo
func pair() (int, int) { return 1, 2 }
var (
 first, second = pair()
 _, last int = pair()
 m = map[int]int{}
 value, ok = m[0]
 left, right = 1, 2
 x, y int
)
`
	fs := token.NewFileSet()
	f, err := parser.ParseFile(fs, "var.go", src, parser.DeclarationErrors)
	if err != nil {
		t.Fatal(err)
	}
	b := NewUASTBuilder("demo", nil, fs)
	decl := f.Decls[1].(*ast.GenDecl)
	got := b.visitGenDecl(decl)
	for _, i := range []int{0, 1, 3} {
		spec := decl.Specs[i].(*ast.ValueSpec)
		vd, ok := got[i].(*VariableDeclaration)
		if !ok {
			t.Errorf("spec %d: got %T, want one declaration", i, got[i])
			continue
		}
		ids, ok := vd.Id.(*TupleExpression)
		if !ok || len(ids.Elements) != len(spec.Names) {
			t.Errorf("spec %d: unexpected target %#v", i, vd.Id)
			continue
		}
		for j, name := range spec.Names {
			id, ok := ids.Elements[j].(*Identifier)
			if !ok || id.Name != name.Name || id.Loc.Start.Column != fs.Position(name.Pos()).Column {
				t.Errorf("spec %d, target %d: %#v", i, j, ids.Elements[j])
			}
		}
		if i == 1 {
			if id, ok := vd.VarType.(*Identifier); !ok || id.Name != "int" {
				t.Errorf("lost explicit type: %#v", vd.VarType)
			}
		} else if _, ok := vd.VarType.(*DynamicType); !ok {
			t.Errorf("spec %d: unexpected type %T", i, vd.VarType)
		}
		if i == 3 {
			if _, ok := vd.Init.(*MemberAccess); !ok {
				t.Errorf("map lookup: %T", vd.Init)
			}
		} else if _, ok := vd.Init.(*CallExpression); !ok {
			t.Errorf("pair: %T", vd.Init)
		}
	}
	for _, i := range []int{4, 5} {
		seq, ok := got[i].(*Sequence)
		if !ok || len(seq.Expressions) != 2 {
			t.Errorf("spec %d: expected two separate declarations, got %#v", i, got[i])
		}
	}
}
