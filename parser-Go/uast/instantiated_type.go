package uast

import "go/ast"

// Named type arguments use the same structure as their enclosing type.
// Parentheses and the bracket list belong to the type, not its identifier.
func (u *Builder) instantiatedType(expr, base ast.Expr, args []ast.Expr) Type {
	var name *ast.Ident
	var scope Type
	switch n := ast.Unparen(base).(type) {
	case *ast.Ident:
		name = n
	case *ast.SelectorExpr:
		name = n.Sel
		scope = u.instantiatedType(n.X, n.X, nil)
	default:
		// Keep the existing representation for incomplete or non-name bases.
		return u.visit(expr)
	}
	t := &ScopedType{Type: "ScopedType", Id: u.visit(name).(*Identifier), Scope: scope}
	for _, arg := range args {
		var typ Type
		switch ast.Unparen(arg).(type) {
		case *ast.Ident, *ast.SelectorExpr:
			typ = u.instantiatedType(arg, arg, nil)
		default:
			typ = u.visitAsType(&arg)
		}
		t.TypeArguments = append(t.TypeArguments, typ)
	}
	return u.packPos(t, expr)
}
