import ast
import json
import unittest

from uast.visitor import UASTTransformer


def declarations(source):
    tree = ast.parse(source, filename="types.py")
    tree.sourcefile = "types.py"
    return [json.loads(node.to_json()) for node in UASTTransformer().visit(tree)]


class TypeParametersTest(unittest.TestCase):
    def test_ordinary_declarations_omit_type_parameters(self):
        for decl in declarations("class Plain: pass\ndef ordinary(value): pass"):
            self.assertNotIn("typeParameters", decl["_meta"])

    @unittest.skipUnless(hasattr(ast, "TypeVar"), "requires Python 3.12")
    def test_class_and_async_method_keep_separate_parameter_lists(self):
        source = (
            "@final\nclass Box[T: Base, *Ts](Parent):\n"
            "    async def use[T: (str, int), **P](self, value: T): pass"
        )
        box, = declarations(source)
        bound, variadic = box["_meta"]["typeParameters"]
        self.assertEqual((bound["id"]["type"], bound["id"]["name"]), ("Identifier", "T"))
        self.assertEqual(bound["kind"], "TypeVar")
        self.assertEqual(bound["bounds"][0]["id"]["name"], "Base")
        self.assertNotIn("constraints", bound)
        expected = ast.parse(source).body[0].type_params[0]
        self.assertEqual(bound["loc"]["sourcefile"], "types.py")
        self.assertEqual(bound["loc"]["start"], {"line": expected.lineno, "column": expected.col_offset + 1})
        self.assertEqual(bound["loc"]["end"]["column"], expected.end_col_offset + 1)
        self.assertEqual((variadic["kind"], variadic["id"]["name"]), ("TypeVarTuple", "Ts"))
        self.assertEqual(box["supers"][0]["name"], "Parent")
        self.assertEqual(box["_meta"]["decorators"][0]["name"], "final")

        method, = box["body"]
        self.assertTrue(method["_meta"]["isAsync"])
        choice, signature = method["_meta"]["typeParameters"]
        self.assertEqual(choice["id"]["name"], "T")
        self.assertEqual(choice["bounds"], [])
        self.assertEqual([t["kind"] for t in choice["constraints"]], ["string", "number"])
        self.assertEqual((signature["kind"], signature["id"]["name"]), ("ParamSpec", "P"))
        # The receiver is represented separately by the Python parser.
        self.assertEqual([p["id"]["name"] for p in method["parameters"]], ["value"])

    @unittest.skipUnless(hasattr(ast, "TypeAlias"), "requires Python 3.12")
    def test_alias_and_function_keep_parameters_in_source_order(self):
        alias, fn = declarations("type Pair[K, V] = tuple[K, V]\ndef identity[T](value: T) -> T: return value")
        self.assertEqual([p["id"]["name"] for p in alias["_meta"]["typeParameters"]], ["K", "V"])
        self.assertEqual(len(alias["supers"]), 1)
        param, = fn["_meta"]["typeParameters"]
        self.assertEqual(param["id"]["name"], "T")
        self.assertEqual(param["bounds"], [])
        self.assertNotIn("defaultText", param)
        self.assertEqual(len(fn["parameters"]), 1)

    @unittest.skipUnless(hasattr(ast, "TypeVar"), "requires Python 3.12")
    def test_qualified_bounds_and_forward_references_are_types(self):
        decl, = declarations("class View[T: pkg.Parent, U: pkg.Pair[T, other.Key], V: 'Later']: pass")
        parent, pair, later = [p["bounds"][0] for p in decl["_meta"]["typeParameters"]]
        self.assertEqual(parent["type"], "ScopedType")
        self.assertEqual(parent["scope"]["id"]["name"], "pkg")
        self.assertEqual(parent["id"]["name"], "Parent")
        self.assertEqual(pair["scope"]["id"]["name"], "pkg")
        self.assertEqual([t["id"]["name"] for t in pair["typeArguments"]], ["T", "Key"])
        self.assertEqual(pair["typeArguments"][1]["scope"]["id"]["name"], "other")
        self.assertEqual(later["type"], "DynamicType")
        self.assertEqual(later["id"]["name"], "Later")

    @unittest.skipUnless("default_value" in getattr(getattr(ast, "TypeVar", None), "_fields", ()),
                         "requires Python 3.13")
    def test_defaults_preserve_type_variadic_and_parameter_list_syntax(self):
        decl, = declarations("class Config[T = int, *Ts = *tuple[str], **P = [int, str]]: pass")
        params = decl["_meta"]["typeParameters"]
        self.assertEqual([p["defaultText"] for p in params], ["int", "*tuple[str]", "[int, str]"])


if __name__ == "__main__":
    unittest.main()
