package uast

import (
	"go/ast"
	"go/parser"
	"go/token"
	"testing"
)

func findCompileUnit(info *PackagePathInfo, name string) *CompileUnit {
	if info == nil {
		return nil
	}
	if nodeInfo, ok := info.Files[name]; ok {
		if unit, ok := nodeInfo.Node.(*CompileUnit); ok {
			return unit
		}
	}
	for _, sub := range info.Subs {
		if unit := findCompileUnit(sub, name); unit != nil {
			return unit
		}
	}
	return nil
}

func buildSingleFileUAST(t *testing.T, src string) *CompileUnit {
	t.Helper()
	fset := token.NewFileSet()
	file, err := parser.ParseFile(fset, "test.go", src, parser.DeclarationErrors)
	if err != nil {
		t.Fatalf("parse failed: %v", err)
	}
	pkg := &ast.Package{
		Name:  "p",
		Files: map[string]*ast.File{"test.go": file},
	}
	b := NewUASTBuilder("test", map[string]*ast.Package{"p": pkg}, fset)
	b.Build()
	unit := findCompileUnit(b.GetResult(), "test.go")
	if unit == nil {
		t.Fatalf("missing compile unit for test.go")
	}
	return unit
}

func findFuncBody(t *testing.T, unit *CompileUnit, name string) *ScopedStatement {
	t.Helper()
	for _, stmt := range unit.Body {
		if fn, ok := stmt.(*FunctionDefinition); ok {
			if id, ok := fn.Id.(*Identifier); ok && id.Name == name {
				if body, ok := fn.Body.(*ScopedStatement); ok {
					return body
				}
				t.Fatalf("func %s body: expected *ScopedStatement, got %T", name, fn.Body)
			}
		}
	}
	t.Fatalf("function %s not found in compile unit", name)
	return nil
}

func TestDeferAndGoWithNewExpressionDoNotPanic(t *testing.T) {
	src := `package p
func f() {
	defer new(int)
	go new(string)
	defer println("ok")
	go println("ok")
}
`
	unit := buildSingleFileUAST(t, src)
	body := findFuncBody(t, unit, "f")
	if len(body.Body) != 4 {
		t.Fatalf("expected 4 statements, got %d", len(body.Body))
	}

	deferNew, ok := body.Body[0].(*NewExpression)
	if !ok {
		t.Fatalf("stmt 0: expected *NewExpression, got %T", body.Body[0])
	}
	if !deferNew.Meta.Defer {
		t.Fatalf("stmt 0: expected Meta.Defer to be true")
	}

	goNew, ok := body.Body[1].(*NewExpression)
	if !ok {
		t.Fatalf("stmt 1: expected *NewExpression, got %T", body.Body[1])
	}
	if !goNew.Meta.Async {
		t.Fatalf("stmt 1: expected Meta.Async to be true")
	}

	deferCall, ok := body.Body[2].(*CallExpression)
	if !ok || !deferCall.Meta.Defer {
		t.Fatalf("stmt 2: expected *CallExpression with Meta.Defer=true, got %T (%+v)", body.Body[2], body.Body[2])
	}

	goCall, ok := body.Body[3].(*CallExpression)
	if !ok || !goCall.Meta.Async {
		t.Fatalf("stmt 3: expected *CallExpression with Meta.Async=true, got %T (%+v)", body.Body[3], body.Body[3])
	}
}

func TestSliceBoundsNonDecimalAndCharLiteralsDoNotPanic(t *testing.T) {
	src := `package p
func f() {
	a := []int{1, 2, 3, 4}
	b := a[0x0:0x2]
	c := a[0o0:0o2]
	d := a[0b0:0b10]
	e := a[0:1_0]
	g := a['a':'c']
	_, _, _, _, _ = b, c, d, e, g
}
`
	unit := buildSingleFileUAST(t, src)
	body := findFuncBody(t, unit, "f")

	expectedSizes := map[string]string{
		"b": "2",
		"c": "2",
		"d": "2",
		"e": "10",
	}
	matched := 0
	for _, stmt := range body.Body {
		vd, ok := stmt.(*VariableDeclaration)
		if !ok {
			continue
		}
		id, ok := vd.Id.(*Identifier)
		if !ok {
			continue
		}
		arrTy, ok := vd.VarType.(*ArrayType)
		if !ok {
			continue
		}
		if want, check := expectedSizes[id.Name]; check {
			lit, ok := arrTy.Size.(*Literal)
			if !ok || lit.Value != want {
				t.Fatalf("var %s: expected array size %q, got %#v", id.Name, want, arrTy.Size)
			}
			matched++
		}
		if id.Name == "g" {
			if _, isNoop := arrTy.Size.(*Noop); !isNoop && arrTy.Size != nil {
				t.Fatalf("var g (rune bounds): expected nil or *Noop size when non-INT bounds are skipped, got %#v", arrTy.Size)
			}
		}
	}
	if matched != len(expectedSizes) {
		t.Fatalf("expected to verify %d slice bounds, got %d", len(expectedSizes), matched)
	}
}
