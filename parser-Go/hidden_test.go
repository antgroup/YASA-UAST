package main

import (
	"go/token"
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestPreparePackagePrunesHiddenSubtrees(t *testing.T) {
	root := t.TempDir()
	for _, name := range []string{".nested/leaf", ".direct", ".direct/leaf", "visible.v1/leaf"} {
		dir := filepath.Join(root, name)
		require.NoError(t, os.MkdirAll(dir, 0755))
		require.NoError(t, os.WriteFile(filepath.Join(dir, "same.go"), []byte("package demo\n"), 0644))
	}

	packages, err := preparePackage("example.com", root, token.NewFileSet())
	require.NoError(t, err)
	key := filepath.Join("/", "visible.v1", "leaf")
	require.Contains(t, packages, key)
	require.Contains(t, packages[key].Files, filepath.Join(root, "visible.v1", "leaf", "same.go"))
	require.Len(t, packages, 1)
}
