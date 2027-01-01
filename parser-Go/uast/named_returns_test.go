package uast

import (
	"go/parser"
	"go/token"
	"reflect"
	"testing"
)

func TestBareReturnsStayInTheirOwnFunction(t *testing.T) {
	const src = `package demo
func outer() (x int) {
    cb := func(){ return }
    cb()
    defer func(){ if x == 0 { return } }()
    if x > 0 { return }
    return
}
func pair() (a,b int) {
    fn := func() (y int){return}
    a = fn()
    func() { return }()
    return
}
func explicit() (x int) {
    fn := func() int { return 42 }
    return fn()
}
`
	fset := token.NewFileSet()
	file, err := parser.ParseFile(fset, "returns.go", src, parser.DeclarationErrors)
	if err != nil {
		t.Fatal(err)
	}
	b := NewUASTBuilder("demo", nil, fset)
	// Inspect the entire tree, including callbacks, independently of the
	// traversal used to fill in named results.
	got := map[int]string{}
	for _, decl := range file.Decls {
		b.recursiveActionInUNode(b.visit(decl), func(n UNode) {
			ret, ok := n.(*ReturnStatement)
			if !ok {
				return
			}
			line := ret.Loc.Start.Line
			switch arg := ret.Argument.(type) {
			case *Noop:
				got[line] = "bare"
			case *Identifier:
				got[line] = arg.Name
			case *TupleExpression:
				for _, elem := range arg.Elements {
					got[line] += elem.(*Identifier).Name
				}
			case *Literal:
				got[line] = arg.Value
			case *CallExpression:
				got[line] = "call"
			default:
				t.Errorf("line %d: unexpected result %T", line, arg)
			}
		})
	}
	want := map[int]string{3: "bare", 5: "bare", 6: "x", 7: "x", 10: "y", 12: "bare", 13: "ab", 16: "42", 17: "call"}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("returns by line: got %v, want %v", got, want)
	}
}
