package main

import (
	"go/token"
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestPreparePackageDotRoots(t *testing.T) {
	root := t.TempDir()
	for _, dir := range []string{root, filepath.Join(root, "sub"), filepath.Join(root, ".hidden")} {
		require.NoError(t, os.MkdirAll(dir, 0755))
		require.NoError(t, os.WriteFile(filepath.Join(dir, "a.go"), []byte("package demo\n"), 0644))
	}

	// Join would remove the trailing dot segments before the walk.
	sep := string(filepath.Separator)
	for _, path := range []string{root + sep + ".", filepath.Join(root, "sub") + sep + ".."} {
		packages, err := preparePackage("example.com", path, token.NewFileSet())
		require.NoError(t, err)
		require.Len(t, packages, 2, "root %q", path)
		for _, dir := range []string{".", "sub"} {
			key := filepath.Join("/", dir)
			require.Contains(t, packages, key)
			require.Contains(t, packages[key].Files, filepath.Join(root, dir, "a.go"))
		}
	}

	hidden := filepath.Join(root, ".hidden")
	for _, path := range []string{hidden, hidden + sep + "."} {
		packages, err := preparePackage("example.com", path, token.NewFileSet())
		require.NoError(t, err)
		require.Empty(t, packages, "root %q", path)
	}
}
