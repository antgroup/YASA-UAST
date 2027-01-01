package uast

import (
	"go/ast"
	"go/parser"
	"go/token"
	"testing"
)

func TestIndexedCallee(t *testing.T) {
	const src = `package demo
func generic[T any]() {}
func two[T,U any]() {}
func key() int { return 0 }
func f(table []func(), state struct{ i int }, n int) {
 table[0]()
 table[n]()
 table[state.i]()
 table[key()]()
 generic[int]()
 generic[struct{ i int }]()
 two[int,string]()
}
`
	fs := token.NewFileSet()
	file, err := parser.ParseFile(fs, "calls.go", src, parser.DeclarationErrors)
	if err != nil {
		t.Fatal(err)
	}
	b := NewUASTBuilder("demo", nil, fs)
	stmts := file.Decls[3].(*ast.FuncDecl).Body.List
	for i, s := range stmts {
		call := s.(*ast.ExprStmt).X.(*ast.CallExpr)
		got := b.visit(call).(*CallExpression)
		if i >= 4 {
			id, ok := got.Callee.(*Identifier)
			if !ok || id.Name != []string{"generic", "generic", "two"}[i-4] {
				t.Errorf("unexpected generic callee %T", got.Callee)
			}
			continue
		}
		member, ok := got.Callee.(*MemberAccess)
		if !ok || !member.Computed {
			t.Errorf("line %d: expected computed callee, got %T", fs.Position(call.Pos()).Line, got.Callee)
			continue
		}
		if id, ok := member.Object.(*Identifier); !ok || id.Name != "table" {
			t.Errorf("unexpected table %#v", member.Object)
		}
		index := call.Fun.(*ast.IndexExpr).Index
		loc := member.Property.GetLocation()
		if loc == nil || loc.Start.Column != fs.Position(index.Pos()).Column || loc.End.Column != fs.Position(index.End()).Column {
			t.Errorf("wrong index span at %v: %+v", fs.Position(index.Pos()), loc)
		}
		if i == 3 {
			key, ok := member.Property.(*CallExpression)
			if !ok || key.Callee.(*Identifier).Name != "key" {
				t.Errorf("missing key call: %#v", member.Property)
			}
		}
		if i == 2 {
			field, ok := member.Property.(*MemberAccess)
			if !ok || field.Computed {
				t.Errorf("selector must stay inside the index: %#v", member.Property)
			}
		}
	}
}
