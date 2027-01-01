package uast

import (
	"go/ast"
	"go/parser"
	"go/token"
	"testing"
)

func TestSwitchCaseLocations(t *testing.T) {
	const src = `package demo
func f(x any, n int) {
 switch n {
 case 0:
 case 1, 2:
  switch {
  case n > 0: n--
  default:
  }
 default: n++
 }
 switch x.(type) {
 case string, int: return
 default:
 }
}
`
	fs := token.NewFileSet()
	f, err := parser.ParseFile(fs, "switch.go", src, parser.DeclarationErrors)
	if err != nil {
		t.Fatal(err)
	}
	b := NewUASTBuilder("demo", nil, fs)
	ast.Inspect(f, func(n ast.Node) bool {
		var body *ast.BlockStmt
		switch s := n.(type) {
		case *ast.SwitchStmt:
			body = s.Body
		case *ast.TypeSwitchStmt:
			body = s.Body
		default:
			return true
		}
		got := b.visit(n).(*SwitchStatement).Cases
		if len(got) != len(body.List) {
			t.Fatalf("got %d clauses, want %d", len(got), len(body.List))
		}
		for i, c := range body.List {
			start, end := fs.Position(c.Pos()), fs.Position(c.End())
			loc := got[i].Loc
			if loc == nil || loc.SourceFile != start.Filename || loc.Start.Line != start.Line || loc.Start.Column != start.Column || loc.End.Line != end.Line || loc.End.Column != end.Column {
				t.Errorf("case at %v: got %+v, want %v to %v", start, loc, start, end)
			}
		}
		return true
	})
}
