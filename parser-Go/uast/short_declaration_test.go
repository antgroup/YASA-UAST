package uast

import (
	"go/ast"
	"go/parser"
	"go/token"
	"go/types"
	"reflect"
	"testing"
)

func TestShortDeclarationBindings(t *testing.T) {
	const src = `package p
type T int
func (recv T) f(arg int, data any, ch chan int) (result int) {
    arg, a := 1, 2
    a, b := 3, 4
    var prev int
    { var inner int; _ = inner }
    inner, prev := 5, 6
    { a, shadow := 7, 8; _, _ = a, shadow }
    result, _, c := 9, 10, 11
    c += 12
    if a, tmp := 13, 14; a < tmp { a++ }
    tmp, prev := 15, 16
    for i, j := 17, 18; i < j; i++ {}
    i, j := 19, 20
    switch v := data; v := v.(type) {
    case int: v, ok := 21, 22; _, _ = v, ok
    case string: v, ok := "v", 23; _, _ = v, ok
    }
    select {
    case x := <-ch: x, k := 24, 25; _, _ = x, k
    default: x, k := 26, 27; _, _ = x, k
    }
    recv, z := recv+1, 28
    pair := func() (int, int) { return 1, 2 }
    left, right := pair()
    left, more := right, 29
    _, _, _, _ = recv, z, left, more
    return arg + a + b + prev + inner + result + c + tmp + i + j
}`
	for _, mode := range []parser.Mode{parser.DeclarationErrors, parser.SkipObjectResolution} {
		fset := token.NewFileSet()
		file, err := parser.ParseFile(fset, "sample.go", src, mode)
		if err != nil {
			t.Fatal(err)
		}
		info := types.Info{Defs: make(map[*ast.Ident]types.Object)}
		if _, err = new(types.Config).Check("p", fset, []*ast.File{file}, &info); err != nil {
			t.Fatal(err)
		}

		// Match by source position, so repeated names and shadowing are distinct.
		want := make(map[Position]string)
		ast.Inspect(file, func(n ast.Node) bool {
			a, ok := n.(*ast.AssignStmt)
			if !ok || len(a.Lhs) != len(a.Rhs) {
				return true
			}
			for i, lhs := range a.Lhs {
				id := lhs.(*ast.Ident)
				op := a.Tok.String()
				if a.Tok == token.DEFINE {
					// The type switch guard binds an implicit object per case.
					guard, isGuard := a.Rhs[i].(*ast.TypeAssertExpr)
					if (id.Name == "_" || info.Defs[id] == nil) && !(isGuard && guard.Type == nil) {
						op = "="
					}
				}
				pos := fset.Position(id.Pos())
				want[Position{Line: pos.Line, Column: pos.Column}] = id.Name + op
			}
			return true
		})
		b := NewUASTBuilder("p", nil, fset)
		fn := b.visit(file.Decls[1])
		b.recursiveActionInUNode(fn, func(n UNode) {
			var target UNode
			var op string
			switch stmt := n.(type) {
			case *VariableDeclaration:
				target, op = stmt.Id, ":="
			case *AssignmentExpression:
				target, op = stmt.Left, stmt.Operator
				if op == ":=" {
					t.Error("unexpected := assignment operator")
				}
			default:
				return
			}
			if id, ok := target.(*Identifier); ok && id.Loc != nil {
				pos := id.Loc.Start
				if expected, ok := want[pos]; ok {
					if got := id.Name + op; got != expected {
						t.Errorf("%v: got %s, want %s", pos, got, expected)
					}
					delete(want, pos)
				}
			}
		})
		if len(want) != 0 {
			t.Errorf("mode %v: missing bindings %v", mode, want)
		}
	}
}

func TestShortDeclarationTypes(t *testing.T) {
	const src = `package p
type S []int
type A [2]int
func f(x int) {
    slice, array := S{1,2}, A{1,2}
    named, unnamed := slice[:1], array[:1]
    _, _ = named, unnamed
    var n int
    s, x, y := "a", 1, n
    i, text := 2, "x"
    a, b := i, text
    var count, message = 7, "ok"
    c, d := message, count
    x, xs := 0, []int{1, 2}
    part := xs[:0x1]
    strs, nums := []string{"s"}, []int{4, 5}
    first, other := strs[:1], nums[1:2]
    tail, prefix := nums[1:], nums[:x]
    wrapped, val := ([]int{2,3}), ((4))
    var msg = ("text")
    part2, num, str := ((wrapped))[(0):(0x1)], val, msg
    _, _, _ = part2, num, str
    _, _, _, _, _, _, _, _, _, _, _ = s, y, a, b, c, d, part, first, other, tail, prefix
}`
	fset := token.NewFileSet()
	file, err := parser.ParseFile(fset, "sample.go", src, parser.DeclarationErrors)
	if err != nil {
		t.Fatal(err)
	}
	b := NewUASTBuilder("p", nil, fset)
	fn := b.visit(file.Decls[2]).(*FunctionDefinition)
	want := map[string]string{
		"named": "S", "unnamed": "[]int", "part2": "[]int", "num": "int", "str": "string",
		"s": "string", "y": "int", "a": "int", "b": "string", "c": "string", "d": "int",
		"part": "[]int", "first": "[]string", "other": "[]int", "tail": "[]int", "prefix": "[]int",
	}
	for _, stmt := range fn.Body.(*ScopedStatement).Body {
		decl, ok := stmt.(*VariableDeclaration)
		if !ok {
			continue
		}
		id := decl.Id.(*Identifier)
		expected, ok := want[id.Name]
		if !ok {
			continue
		}
		if !reflect.DeepEqual(id.Meta.Type, decl.VarType) {
			t.Errorf("%s: inconsistent type metadata", id.Name)
		}
		var got string
		switch typ := decl.VarType.(type) {
		case *Identifier:
			got = typ.Name
		case *ArrayType:
			got = "[]" + typ.Element.(*Identifier).Name
			if id.Name == "tail" || id.Name == "prefix" {
				if _, ok := typ.Size.(*Noop); !ok {
					t.Errorf("%s: expected unknown size, got %v", id.Name, typ.Size)
				}
			} else if size, ok := typ.Size.(*Literal); !ok || size.Value != "1" {
				t.Errorf("%s: expected size 1, got %v", id.Name, typ.Size)
			}
		}
		if got != expected {
			t.Errorf("%s: got %s, want %s", id.Name, got, expected)
		}
		delete(want, id.Name)
	}
	if len(want) != 0 {
		t.Errorf("missing declarations %v", want)
	}
}

func TestShortDeclarationPreservesExplicitType(t *testing.T) {
	const src = `package p
type Box[T any] struct { Item T }
func f() {
    var orig Box[int]
    var ptr *Box[string]
    a, b := orig, ptr
    c, d := ((orig)), (ptr)
    _, _ = c, d
    _, _ = a, b
}`
	fset := token.NewFileSet()
	file, err := parser.ParseFile(fset, "sample.go", src, parser.DeclarationErrors)
	if err != nil {
		t.Fatal(err)
	}
	b := NewUASTBuilder("p", nil, fset)
	fn := b.visit(file.Decls[1]).(*FunctionDefinition)
	declarations := make(map[string]*VariableDeclaration)
	for _, stmt := range fn.Body.(*ScopedStatement).Body {
		if decl, ok := stmt.(*VariableDeclaration); ok {
			declarations[decl.Id.(*Identifier).Name] = decl
		}
	}
	for name, source := range map[string]string{"a": "orig", "b": "ptr", "c": "orig", "d": "ptr"} {
		dst, srcDecl := declarations[name], declarations[source]
		if dst == nil || srcDecl == nil {
			t.Fatalf("missing declaration for %s or %s", name, source)
		}
		if !reflect.DeepEqual(dst.VarType, srcDecl.VarType) || !reflect.DeepEqual(dst.Id.(*Identifier).Meta.Type, srcDecl.VarType) {
			t.Errorf("%s: got %T, want the declared type of %s (%T)", name, dst.VarType, source, srcDecl.VarType)
		}
	}
}
