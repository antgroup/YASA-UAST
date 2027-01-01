//! Minimal UAST node construction helpers for `uast4rs`.
//!
//! Every node follows YASA UAST shape: `type`, `loc`, `_meta` + fields.
//! `line`/`column` are 1-based; Rust parser columns are Unicode code point
//! columns (end exclusive), matching `_meta.columnUnit = "unicode_codepoint"`.

use proc_macro2::Span;
use serde_json::{json, Map, Value};

pub const UAST_VERSION: &str = "0.1.64";
pub const COLUMN_UNIT: &str = "unicode_codepoint";

pub fn empty_meta() -> Value {
    json!({})
}

pub fn location(span: Span, sourcefile: &str) -> Value {
    let s = span.start();
    let e = span.end();
    let (start_line, start_col) = (s.line.max(1), s.column + 1);
    let (mut end_line, mut end_col) = (e.line.max(1), e.column + 1);
    if end_line < start_line || (end_line == start_line && end_col < start_col) {
        end_line = start_line;
        end_col = start_col;
    }
    json!({
        "sourcefile": sourcefile,
        "start": { "line": start_line, "column": start_col },
        "end": { "line": end_line, "column": end_col }
    })
}

pub fn make_node(ty: &str, span: Span, file: &str, fields: Value, meta: Value) -> Value {
    let mut map = match fields {
        Value::Object(m) => m,
        _ => Map::new(),
    };
    map.insert("type".to_string(), Value::String(ty.to_string()));
    map.insert("loc".to_string(), location(span, file));
    let meta_value = match meta {
        Value::Object(m) => Value::Object(m),
        Value::Null => empty_meta(),
        other => json!({ "value": other }),
    };
    map.insert("_meta".to_string(), meta_value);
    Value::Object(map)
}

pub fn noop(span: Span, file: &str, meta: Value) -> Value {
    make_node("Noop", span, file, json!({}), meta)
}

pub fn identifier(name: &str, span: Span, file: &str, meta: Value) -> Value {
    make_node("Identifier", span, file, json!({ "name": name }), meta)
}

pub fn literal(value: Value, literal_type: &str, span: Span, file: &str, meta: Value) -> Value {
    make_node(
        "Literal",
        span,
        file,
        json!({ "value": value, "literalType": literal_type }),
        meta,
    )
}

pub fn string_literal(value: &str, span: Span, file: &str, meta: Value) -> Value {
    literal(Value::String(value.to_string()), "string", span, file, meta)
}

pub fn number_literal(value: i64, span: Span, file: &str, meta: Value) -> Value {
    literal(json!(value), "number", span, file, meta)
}

pub fn bool_literal(value: bool, span: Span, file: &str, meta: Value) -> Value {
    literal(json!(value), "boolean", span, file, meta)
}

pub fn dynamic_type(span: Span, file: &str, meta: Value) -> Value {
    make_node("DynamicType", span, file, json!({}), meta)
}

pub fn void_type(span: Span, file: &str, meta: Value) -> Value {
    make_node("VoidType", span, file, json!({}), meta)
}

pub fn primitive_type(kind: &str, name: &str, span: Span, file: &str, meta: Value) -> Value {
    make_node(
        "PrimitiveType",
        span,
        file,
        json!({
            "id": identifier(name, span, file, empty_meta()),
            "kind": kind
        }),
        meta,
    )
}

pub fn scoped_type(
    name: &str,
    scope: Option<Value>,
    type_arguments: Vec<Value>,
    span: Span,
    file: &str,
    meta: Value,
) -> Value {
    make_node(
        "ScopedType",
        span,
        file,
        json!({
            "id": identifier(name, span, file, empty_meta()),
            "scope": scope.unwrap_or(Value::Null),
            "typeArguments": Value::Array(type_arguments)
        }),
        meta,
    )
}

pub fn pointer_type(kind: &str, element: Value, span: Span, file: &str, meta: Value) -> Value {
    let id_name = if kind == "reference" {
        "ReferenceType"
    } else {
        "PointerType"
    };
    make_node(
        "PointerType",
        span,
        file,
        json!({
            "id": identifier(id_name, span, file, empty_meta()),
            "element": element,
            "kind": kind
        }),
        meta,
    )
}

pub fn array_type(
    element: Value,
    size: Option<Value>,
    span: Span,
    file: &str,
    meta: Value,
) -> Value {
    let mut fields = json!({
        "id": identifier("ArrayType", span, file, empty_meta()),
        "element": element
    });
    if let Some(size) = size {
        fields["size"] = size;
    }
    make_node("ArrayType", span, file, fields, meta)
}

pub fn map_type_node(key: Value, value: Value, span: Span, file: &str, meta: Value) -> Value {
    make_node(
        "MapType",
        span,
        file,
        json!({
            "id": identifier("MapType", span, file, empty_meta()),
            "keyType": key,
            "valueType": value
        }),
        meta,
    )
}

pub fn tuple_type(elements: Vec<Value>, span: Span, file: &str, meta: Value) -> Value {
    make_node(
        "TupleType",
        span,
        file,
        json!({
            "id": identifier("TupleType", span, file, empty_meta()),
            "elements": Value::Array(elements)
        }),
        meta,
    )
}

pub fn member_access(
    object: Value,
    property: Value,
    computed: bool,
    span: Span,
    file: &str,
    meta: Value,
) -> Value {
    make_node(
        "MemberAccess",
        span,
        file,
        json!({
            "object": object,
            "property": property,
            "computed": computed
        }),
        meta,
    )
}

pub fn call_expr(
    callee: Value,
    arguments: Vec<Value>,
    span: Span,
    file: &str,
    meta: Value,
) -> Value {
    make_node(
        "CallExpression",
        span,
        file,
        json!({
            "callee": callee,
            "arguments": Value::Array(arguments)
        }),
        meta,
    )
}

pub fn var_decl(
    id: Value,
    init: Value,
    var_type: Value,
    variable_param: bool,
    span: Span,
    file: &str,
    meta: Value,
) -> Value {
    make_node(
        "VariableDeclaration",
        span,
        file,
        json!({
            "id": id,
            "init": init,
            "cloned": false,
            "varType": var_type,
            "variableParam": variable_param
        }),
        meta,
    )
}

pub fn scoped_stmt(body: Vec<Value>, id: Value, span: Span, file: &str, meta: Value) -> Value {
    make_node(
        "ScopedStatement",
        span,
        file,
        json!({
            "body": Value::Array(body),
            "id": id
        }),
        meta,
    )
}

#[allow(clippy::too_many_arguments)]
pub fn function_def(
    id: Value,
    parameters: Vec<Value>,
    return_type: Value,
    body: Value,
    modifiers: Vec<String>,
    span: Span,
    file: &str,
    meta: Value,
) -> Value {
    make_node(
        "FunctionDefinition",
        span,
        file,
        json!({
            "id": id,
            "parameters": Value::Array(parameters),
            "returnType": return_type,
            "body": body,
            "modifiers": Value::Array(modifiers.into_iter().map(Value::String).collect())
        }),
        meta,
    )
}

pub fn import_expr(
    from: Value,
    local: Value,
    imported: Value,
    span: Span,
    file: &str,
    meta: Value,
) -> Value {
    make_node(
        "ImportExpression",
        span,
        file,
        json!({
            "from": from,
            "local": local,
            "imported": imported
        }),
        meta,
    )
}

pub fn return_stmt(argument: Value, span: Span, file: &str, meta: Value) -> Value {
    make_node(
        "ReturnStatement",
        span,
        file,
        json!({ "argument": argument, "isYield": false }),
        meta,
    )
}

pub fn expression_stmt(expression: Value, span: Span, file: &str, meta: Value) -> Value {
    make_node(
        "ExpressionStatement",
        span,
        file,
        json!({ "expression": expression }),
        meta,
    )
}

pub fn assignment(
    left: Value,
    right: Value,
    operator: &str,
    span: Span,
    file: &str,
    meta: Value,
) -> Value {
    make_node(
        "AssignmentExpression",
        span,
        file,
        json!({
            "left": left,
            "right": right,
            "operator": operator,
            "cloned": false
        }),
        meta,
    )
}

pub fn binary(op: &str, left: Value, right: Value, span: Span, file: &str, meta: Value) -> Value {
    make_node(
        "BinaryExpression",
        span,
        file,
        json!({
            "operator": op,
            "left": left,
            "right": right
        }),
        meta,
    )
}

pub fn unary(
    op: &str,
    argument: Value,
    is_suffix: bool,
    span: Span,
    file: &str,
    meta: Value,
) -> Value {
    make_node(
        "UnaryExpression",
        span,
        file,
        json!({
            "operator": op,
            "argument": argument,
            "isSuffix": is_suffix
        }),
        meta,
    )
}

pub fn reference_expr(argument: Value, span: Span, file: &str, meta: Value) -> Value {
    make_node(
        "ReferenceExpression",
        span,
        file,
        json!({ "argument": argument }),
        meta,
    )
}

pub fn package_declaration(package_name: Value, span: Span, file: &str, meta: Value) -> Value {
    make_node(
        "PackageDeclaration",
        span,
        file,
        json!({ "packageName": package_name }),
        meta,
    )
}
