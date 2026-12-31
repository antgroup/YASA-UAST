import type * as t from "../ast-types/generated";
import { isNoop, isSequence } from "../validators/generated";

/**
 * Format a declaration's varType or returnType as a compact display label.
 * Named types use angle brackets for type arguments. Collections, channels
 * and functions use Go-style notation across languages. This reads structural
 * fields only, without resolving imports or reconstructing source syntax.
 * Missing, unsupported or cyclic components appear as `?`.
 *
 * @example
 * ```ts
 * import { formatType, identifier, scopedType } from "@ant-yasa/uast-spec";
 *
 * const item = scopedType(identifier("Item"), null);
 * const list = scopedType(identifier("List"), null, [item]);
 * formatType(list); // "List<Item>"
 * ```
 */
export default function formatType(
  type: t.Type | t.Identifier | t.MemberAccess | null | undefined,
): string {
  const active = new Set<t.Node>();

  function render(node: t.Node | string | null | undefined): string {
    // Some Python annotations store a plain string as a DynamicType id.
    if (typeof node === "string") return node || "?";
    if (!node || active.has(node)) return "?";
    active.add(node);
    try {
      return label(node);
    } finally {
      // The same node can occur in several independent type arguments.
      active.delete(node);
    }
  }

  function list(types: t.Node[] | null | undefined): string {
    // Empty Go slices can be serialized as null.
    return (types ?? []).map(render).join(", ");
  }

  function argumentsOf(node: t.Type): string {
    return "typeArguments" in node && node.typeArguments?.length
      ? `<${list(node.typeArguments)}>`
      : "";
  }

  function label(node: t.Node): string {
    switch (node.type) {
      case "Identifier":
        return node.name || "?";
      case "MemberAccess": {
        const base = render(node.object);
        if (!node.computed) return `${base}.${render(node.property)}`;
        const args = isSequence(node.property)
          ? list(node.property.expressions)
          : render(node.property);
        return `${base}[${args}]`;
      }
      case "PrimitiveType": {
        // Python puts the primitive name in kind and uses a placeholder id.
        const name = node.id?.name === "PrimitiveType" ? node.kind : node.id?.name;
        return (name || node.kind || "?") + argumentsOf(node);
      }
      case "ScopedType":
        return (node.scope ? render(node.scope) + "." : "") + render(node.id) + argumentsOf(node);
      case "DynamicType":
        return (node.id ? render(node.id) : "dynamic") + argumentsOf(node);
      case "VoidType":
        return node.id ? render(node.id) : "void";
      case "ArrayType": {
        const size = node.size && !isNoop(node.size) ? render(node.size) : "";
        return `[${size}]${render(node.element)}`;
      }
      case "Literal":
        if (node.value === undefined) return "?";
        return node.literalType === "string" ? JSON.stringify(node.value) : String(node.value);
      case "PointerType":
        return (node.kind === "reference" ? "&" : "*") + render(node.element);
      case "MapType":
        return `map[${render(node.keyType)}]${render(node.valueType)}`;
      case "TupleType":
        return `(${list(node.elements)})`;
      case "ChanType": {
        const value = render(node.valueType);
        if (node.dir === "send") return "chan<- " + value;
        if (node.dir === "receive") return "<-chan " + value;
        return value.startsWith("<-chan ") ? `chan (${value})` : "chan " + value;
      }
      case "FuncType": {
        const params = node.typeParams?.length ? `[${list(node.typeParams)}]` : "";
        const signature = `func${params}(${list(node.params)})`;
        if (!node.results?.length) return signature;
        const results = list(node.results);
        return signature + (node.results.length === 1 ? " " + results : ` (${results})`);
      }
      default:
        return "?";
    }
  }

  return render(type);
}
