"""Constructor synthesis for Python dataclasses."""

import ast
import json
import unittest

from uast.visitor import UASTTransformer


def parse_class(source):
    tree = ast.parse(source)
    tree.sourcefile = "data.py"
    cls = UASTTransformer().visit(tree)[0]
    return json.loads(cls.to_json())


def constructors(cls):
    return [item for item in cls["body"]
            if item["type"] == "FunctionDefinition" and item["id"]["name"] == "__init__"]


class DataclassInitTest(unittest.TestCase):
    def test_disabled_init_keeps_the_field_and_decorator(self):
        cls = parse_class("@dataclass(frozen=True, init=False)\nclass Entry:\n    value: int")
        self.assertEqual(constructors(cls), [])
        self.assertEqual(cls["body"][0]["id"]["name"], "value")
        self.assertEqual(len(cls["_meta"]["decorators"]), 1)

    def test_disabled_init_also_skips_the_empty_class_fallback(self):
        cls = parse_class("@dataclasses.dataclass(init=False)\nclass Marker:\n    pass")
        self.assertEqual(constructors(cls), [])
        self.assertEqual(len(constructors(parse_class("class Plain:\n    pass"))), 1)

    def test_explicit_constructor_survives(self):
        cls = parse_class("@dataclass(init=False)\nclass Entry:\n"
                          "    value: int\n    def __init__(self, raw):\n        self.value = raw")
        init, = constructors(cls)
        self.assertTrue(init["_meta"]["isConstructor"])
        self.assertEqual(init["parameters"][-1]["id"]["name"], "raw")

    def test_other_options_do_not_disable_constructor_generation(self):
        for decorator in ("dataclass", "dataclass()", "dataclass(init=True)",
                          "dataclasses.dataclass(repr=False)"):
            with self.subTest(decorator=decorator):
                cls = parse_class("@" + decorator + "\nclass Entry:\n    value: int")
                init, = constructors(cls)
                self.assertEqual(init["parameters"][0]["id"]["name"], "value")
                self.assertTrue(init["_meta"]["isConstructor"])


if __name__ == "__main__":
    unittest.main()
