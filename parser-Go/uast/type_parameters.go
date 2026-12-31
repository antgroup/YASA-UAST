package uast

import (
	"go/ast"
	"go/format"
	"strings"
)

func (u *Builder) typeParameters(fields *ast.FieldList) []TypeParameter {
	if fields == nil {
		return nil
	}
	params := make([]TypeParameter, 0, fields.NumFields())
	for _, field := range fields.List {
		// Grouped names have distinct locations but share one constraint.
		bound := u.typeParameterBound(field.Type)
		for _, name := range field.Names {
			params = append(params, TypeParameter{
				Id:     u.visit(name).(*Identifier),
				Bounds: []Type{bound},
			})
		}
	}
	return params
}

func (u *Builder) typeParameterBound(expr ast.Expr) Type {
	base := ast.Unparen(expr)
	var args []ast.Expr
	switch n := base.(type) {
	case *ast.IndexExpr:
		base, args = n.X, []ast.Expr{n.Index}
	case *ast.IndexListExpr:
		base, args = n.X, n.Indices
	}

	named := &ScopedType{Type: "ScopedType"}
	switch n := base.(type) {
	case *ast.Ident:
		named.Id = u.visit(n).(*Identifier)
	case *ast.SelectorExpr:
		named.Scope = u.typeParameterBound(n.X)
		named.Id = u.visit(n.Sel).(*Identifier)
	default:
		// A type set such as ~int | ~string is one bound, not two parents.
		bound := &DynamicType{Type: "DynamicType"}
		var text strings.Builder
		if err := format.Node(&text, u.fset, expr); err == nil {
			bound.Meta.GoConstraint = text.String()
		}
		return u.packPos(bound, expr)
	}
	for _, arg := range args {
		named.TypeArguments = append(named.TypeArguments, u.typeParameterBound(arg))
	}
	return u.packPos(named, expr)
}
