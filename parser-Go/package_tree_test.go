package main

import (
	"go/token"
	"os"
	"path/filepath"
	"testing"
)

func TestModulePackageTree(t *testing.T) {
	root := filepath.Join(t.TempDir(), "sample project")
	files := map[string]string{
		"main.go":             "package main",
		"lib/math/value.go":   "package math",
		"other/math/value.go": "package math",
	}
	for name, src := range files {
		file := filepath.Join(root, name)
		if err := os.MkdirAll(filepath.Dir(file), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(file, []byte(src), 0644); err != nil {
			t.Fatal(err)
		}
	}

	fset := token.NewFileSet()
	packages, err := preparePackage("example.org/demo", root, fset)
	if err != nil {
		t.Fatal(err)
	}
	tree := buildPackage("example.org/demo", packages, fset).Subs["/"]
	if tree == nil || len(tree.Files) != 1 || tree.Files[filepath.Join(root, "main.go")] == nil {
		t.Fatal("expected only main.go at the module root")
	}
	for _, dir := range []string{"lib", "other"} {
		parent := tree.Subs[dir]
		if parent == nil || parent.Subs["math"] == nil {
			t.Fatalf("missing package %s/math", dir)
		}
		files := parent.Subs["math"].Files
		if len(files) != 1 || files[filepath.Join(root, dir, "math", "value.go")] == nil {
			t.Fatalf("expected the original source path under %s/math", dir)
		}
	}
}
