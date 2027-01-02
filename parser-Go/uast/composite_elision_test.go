package uast

import (
	"go/ast"
	"go/parser"
	"go/token"
	"reflect"
	"testing"
)

func parseComposite(t *testing.T, expr string) (*Builder, *ast.CompositeLit) {
	t.Helper()
	fs := token.NewFileSet()
	src := `package p
type Point struct{ X,Y int }
type Row []Point
type Table map[int]Row
type Ptr = *Point
type Tree []Tree
var data = ` + expr
	f, err := parser.ParseFile(fs, "test.go", src, parser.DeclarationErrors)
	if err != nil {
		t.Fatal(err)
	}
	b := NewUASTBuilder("p", nil, fs)
	b.prepareBuildPackage(&ast.Package{Files: map[string]*ast.File{"test.go": f}})
	decl := f.Decls[len(f.Decls)-1].(*ast.GenDecl)
	return b, decl.Specs[0].(*ast.ValueSpec).Values[0].(*ast.CompositeLit)
}

// The two spellings must produce the same tree apart from source locations.
func TestElidedCompositeLiterals(t *testing.T) {
	for _, tc := range []struct{ short, long string }{
		{"[...]Point{{1,2}}", "[...]Point{Point{1,2}}"},
		{"[]Point{2: {X:1}}", "[]Point{2: Point{X:1}}"},
		{"[][]Point{{{1,2}}}", "[][]Point{[]Point{Point{1,2}}}"},
		{"[]*Point{{1,2},nil}", "[]*Point{&Point{1,2},nil}"},
		{"map[Point]*Point{{1,2}:{3,4}}", "map[Point]*Point{Point{1,2}:&Point{3,4}}"},
		{"map[*Point][]int{{1,2}:{3,4}}", "map[*Point][]int{&Point{1,2}:[]int{3,4}}"},
		{"Table{1: {{1,2}}}", "Table{1: Row{Point{1,2}}}"},
		{"[]Ptr{{1,2}}", "[]Ptr{&Point{1,2}}"},
		{"Tree{{{}}}", "Tree{Tree{Tree{}}}"},
		{"[]struct{N int}{{1}}", "[]struct{N int}{struct{N int}{1}}"},
	} {
		t.Run(tc.short, func(t *testing.T) {
			build := func(expr string) UNode {
				b, root := parseComposite(t, expr)
				var omitted []*ast.CompositeLit
				ast.Inspect(root, func(x ast.Node) bool {
					if lit, ok := x.(*ast.CompositeLit); ok && lit.Type == nil {
						omitted = append(omitted, lit)
					}
					return true
				})
				got := b.visit(root)
				for _, lit := range omitted {
					if lit.Type != nil {
						t.Error("visitor mutated the parsed Go literal")
					}
				}
				b.recursiveActionInUNode(got, func(n UNode) { n.SetLocation(nil) })
				return got
			}
			if !reflect.DeepEqual(build(tc.short), build(tc.long)) {
				t.Errorf("different UAST for %s and %s", tc.short, tc.long)
			}
		})
	}
}

func TestElidedStructFieldsAndLocations(t *testing.T) {
	b, outer := parseComposite(t, "[]Point{{1,2}}")
	seq := b.visit(outer).(*Sequence)
	inner := seq.Expressions[1].(*AssignmentExpression).Right.(*Sequence)
	decl, ok := inner.Expressions[0].(*VariableDeclaration)
	if !ok {
		t.Fatalf("missing temporary declaration: got %T", inner.Expressions[0])
	}
	want := b.convertToLineColumn(outer.Elts[0])
	if *inner.Loc != *want || *decl.Id.GetLocation() != *want {
		t.Errorf("want brace span %+v, got %+v and %+v", want, inner.Loc, decl.Id.GetLocation())
	}
	if decl.VarType.(*Identifier).Name != "Point" || inner.Expressions[3] != decl.Id {
		t.Error("unexpected result or type")
	}
	for i, name := range []string{"X", "Y"} {
		assign := inner.Expressions[i+1].(*AssignmentExpression)
		left := assign.Left.(*MemberAccess)
		if left.Object != decl.Id || left.Property.(*Identifier).Name != name || assign.Right.(*Literal).Value != []string{"1", "2"}[i] {
			t.Errorf("missing assignment for %s", name)
		}
	}
}

func TestElidedLiteralAcrossFiles(t *testing.T) {
	b, outer := parseComposite(t, "Other{{next()}}")
	// A single-file parse cannot see the declaration in types.go.
	seq := b.visit(outer).(*Sequence)
	inner, ok := seq.Expressions[1].(*AssignmentExpression).Right.(*Sequence)
	if !ok {
		t.Fatalf("lost the element of a container declared in another file")
	}
	decl, ok := inner.Expressions[0].(*VariableDeclaration)
	if !ok {
		t.Fatalf("unbound element: %T", inner.Expressions[0])
	}
	if _, ok := decl.VarType.(*DynamicType); !ok || inner.Expressions[2] != decl.Id {
		t.Error("expected a bound temporary with unknown type")
	}
	init := inner.Expressions[1].(*AssignmentExpression)
	if init.Left.(*MemberAccess).Object != decl.Id || init.Right.(*CallExpression).Callee.(*Identifier).Name != "next" {
		t.Error("lost positional value")
	}

	// With the complete package, resolve both the pointer and its field.
	file, err := parser.ParseFile(b.fset, "types.go", "package p; type Other []*Item; type Item struct{ V int }", 0)
	if err != nil {
		t.Fatal(err)
	}
	pkg := b.pkg
	pkg.Files["types.go"] = file
	b.prepareBuildPackage(pkg)
	seq = b.visit(outer).(*Sequence)
	ref, ok := seq.Expressions[1].(*AssignmentExpression).Right.(*ReferenceExpression)
	if !ok {
		t.Fatal("expected an implicit address of Item")
	}
	inner = ref.Argument.(*Sequence)
	decl = inner.Expressions[0].(*VariableDeclaration)
	init = inner.Expressions[1].(*AssignmentExpression)
	if decl.VarType.(*Identifier).Name != "Item" || init.Left.(*MemberAccess).Property.(*Identifier).Name != "V" {
		t.Error("failed to resolve the element type and field from types.go")
	}
	if decl.Id.GetLocation().SourceFile != "test.go" || decl.VarType.GetLocation().SourceFile != "types.go" {
		t.Error("the value and its inferred type have different source files")
	}
}
