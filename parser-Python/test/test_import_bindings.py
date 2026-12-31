import ast
import json
import symtable
import unittest

from uast.visitor import UASTTransformer


class ImportBindingsTest(unittest.TestCase):
    def declarations(self, source):
        # Compare local names without importing any of the referenced modules.
        tree = ast.parse(source, filename="example.py")
        tree.sourcefile = "example.py"
        declarations = [json.loads(node.to_json()) for node in UASTTransformer().visit(tree)]
        table = symtable.symtable(source, tree.sourcefile, "exec")
        expected = {symbol.get_name() for symbol in table.get_symbols() if symbol.is_imported()}
        self.assertEqual({decl["id"]["name"] for decl in declarations}, expected)
        for decl in declarations:
            self.assertEqual(decl["type"], "VariableDeclaration")
            self.assertEqual(decl["id"]["type"], "Identifier")
            self.assertEqual(decl["init"]["type"], "ImportExpression")
        return declarations

    def test_dotted_modules_bind_the_root_and_keep_every_import(self):
        source = "import xml.etree.ElementTree, xml.dom.minidom\n"
        declarations = self.declarations(source)
        self.assertEqual([decl["id"]["name"] for decl in declarations], ["xml", "xml"])
        self.assertEqual(
            [decl["init"]["imported"]["value"] for decl in declarations],
            ["xml.etree.ElementTree", "xml.dom.minidom"],
        )
        for decl, alias in zip(declarations, ast.parse(source).body[0].names):
            self.assertEqual(decl["loc"]["start"]["column"], alias.col_offset + 1)
            self.assertEqual(decl["loc"]["end"]["column"], alias.end_col_offset + 1)

    def test_aliases_and_simple_imports(self):
        declarations = self.declarations("import os, os.path as path, sys as system\n")
        self.assertEqual(
            [(d["id"]["name"], d["init"]["imported"]["value"]) for d in declarations],
            [("os", "os"), ("path", "os.path"), ("system", "sys")],
        )

    def test_from_imports_keep_relative_paths_and_original_members(self):
        declarations = self.declarations(
            "from . import child\nfrom ..pkg.core import Item as Alias, Other\n"
        )
        self.assertEqual(
            [(d["id"]["name"], d["init"]["from"]["value"], d["init"]["imported"]["name"])
             for d in declarations],
            [("child", ".", "child"), ("Alias", "..pkg.core", "Item"), ("Other", "..pkg.core", "Other")],
        )


if __name__ == "__main__":
    unittest.main()
