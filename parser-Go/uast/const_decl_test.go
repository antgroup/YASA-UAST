package uast

import (
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"testing"
)

func buildConstFile(t *testing.T, src string, more ...string) *CompileUnit {
	t.Helper()
	fs := token.NewFileSet()
	pkg := &ast.Package{Name: "p", Files: map[string]*ast.File{}}
	for i, text := range append([]string{src}, more...) {
		name := fmt.Sprintf("file%d.go", i)
		file, err := parser.ParseFile(fs, name, text, parser.DeclarationErrors)
		if err != nil {
			t.Fatal(err)
		}
		pkg.Files[name] = file
	}
	b := NewUASTBuilder("p", map[string]*ast.Package{"/": pkg}, fs)
	b.Build()
	return b.GetResult().Subs["/"].Files["file0.go"].Node.(*CompileUnit)
}

func TestConstSpecRepetition(t *testing.T) {
	unit := buildConstFile(t, `package p
const (
    A, B uint = 1 << iota, iota + 10
    _, C
    D, E
    F = "x"
    G
)
const H = iota
var V int
`)
	for i, names := range []string{"AB", "_C", "DE"} {
		pair := unit.Body[i+1].(*Sequence)
		if pair.Loc.Start.Line != 3+i || pair.Loc.End.Line != 3+i {
			t.Errorf("%s: wrong declaration span %+v", names, pair.Loc)
		}
		if len(pair.Expressions) != 2 {
			t.Fatalf("%s: want two declarations, got %d", names, len(pair.Expressions))
		}
		for j, item := range pair.Expressions {
			d := item.(*VariableDeclaration)
			name := d.Id.(*Identifier).Name
			if name != string(names[j]) {
				t.Errorf("row %d, column %d: got %s", i, j, name)
			}
			typ, ok := d.VarType.(*Identifier)
			if !ok || typ.Name != "uint" {
				t.Errorf("%s: lost explicit type", name)
			}
			expr, ok := d.Init.(*BinaryExpression)
			if !ok {
				t.Errorf("%s: missing initializer", name)
				continue
			}
			if expr.Operator != []string{"<<", "+"}[j] || expr.Loc.Start.Line != 3 {
				t.Errorf("%s: wrong operator or initializer position: %s at %v", name, expr.Operator, expr.Loc)
			}
			arg := expr.Right
			if j == 1 {
				arg = expr.Left
			}
			lit, ok := arg.(*Literal)
			if !ok || lit.LiteralType != "INT" || lit.Value != []string{"0", "1", "2"}[i] {
				t.Errorf("%s: unexpected iota %#v", name, arg)
			}
		}
	}
	g := unit.Body[5].(*VariableDeclaration)
	if lit, ok := g.Init.(*Literal); !ok || lit.Value != `"x"` || lit == unit.Body[4].(*VariableDeclaration).Init {
		t.Errorf("G should have its own copy of F's initializer: %#v", g.Init)
	}
	if lit, ok := unit.Body[6].(*VariableDeclaration).Init.(*Literal); !ok || lit.Value != "0" {
		t.Error("iota did not restart with the new const declaration")
	}
	if unit.Body[7].(*VariableDeclaration).Init != nil {
		t.Error("var acquired a const initializer")
	}
}

func TestConstIotaBindings(t *testing.T) {
	unit := buildConstFile(t, `package p
func f() {
    const (_ = 42; n = iota)
    const iota = 90
    const (a = iota; b)
}
`)
	body := unit.Body[1].(*FunctionDefinition).Body.(*ScopedStatement).Body
	if n, ok := body[1].(*VariableDeclaration).Init.(*Literal); !ok || n.Value != "1" {
		t.Error("blank spec must count even without iota")
	}
	checkName := func(init Expression) {
		t.Helper()
		if id, ok := init.(*Identifier); !ok || id.Name != "iota" {
			t.Errorf("unexpected replacement of shadowed iota: %#v", init)
		}
	}
	checkName(body[3].(*VariableDeclaration).Init)
	checkName(body[4].(*VariableDeclaration).Init)
	unit = buildConstFile(t, "package p; func f() { const (_ = iota; iota; b) }")
	body = unit.Body[1].(*FunctionDefinition).Body.(*ScopedStatement).Body
	if n, ok := body[1].(*VariableDeclaration).Init.(*Literal); !ok || n.Value != "1" {
		t.Error("a local name comes into scope only after its ConstSpec")
	}
	checkName(body[2].(*VariableDeclaration).Init)
	unit = buildConstFile(t, "package p; const n = iota", "package p; const iota = 42")
	checkName(unit.Body[1].(*VariableDeclaration).Init)
	unit = buildConstFile(t, `package p; import iota "time"; const n = iota.Second`)
	checkName(unit.Body[2].(*VariableDeclaration).Init.(*MemberAccess).Object)
}
