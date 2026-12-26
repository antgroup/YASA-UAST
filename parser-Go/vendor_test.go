package main

import (
	"go/token"
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/require"
)

func vendorProject(t *testing.T) string {
	t.Helper()
	root := t.TempDir()
	for _, name := range []string{"app", "vendor/lib", "lib/vendor/pkg", "vendorx", "vendor-tools"} {
		dir := filepath.Join(root, name)
		require.NoError(t, os.MkdirAll(dir, 0755))
		require.NoError(t, os.WriteFile(filepath.Join(dir, "go.mod"), []byte("module example.com/"+name+"\n"), 0644))
		require.NoError(t, os.WriteFile(filepath.Join(dir, "file.go"), []byte("package demo\n"), 0644))
	}
	return root
}

func TestFindAllGoModSkipsVendor(t *testing.T) {
	root := vendorProject(t)
	paths, err := findAllGoMod(root)
	require.NoError(t, err)
	require.Equal(t, []string{
		filepath.Join(root, "app", "go.mod"),
		filepath.Join(root, "vendor-tools", "go.mod"),
		filepath.Join(root, "vendorx", "go.mod"),
	}, paths)
}

func TestPreparePackageSkipsVendor(t *testing.T) {
	packages, err := preparePackage("example.com", vendorProject(t), token.NewFileSet())
	require.NoError(t, err)
	require.Len(t, packages, 3)
	for _, name := range []string{"app", "vendor-tools", "vendorx"} {
		require.Contains(t, packages, filepath.Join("/", name))
	}
}

func TestExplicitVendorRoot(t *testing.T) {
	root := filepath.Join(vendorProject(t), "vendor")
	paths, err := findAllGoMod(root)
	require.NoError(t, err)
	require.Equal(t, []string{filepath.Join(root, "lib", "go.mod")}, paths)

	packages, err := preparePackage("example.com", root, token.NewFileSet())
	require.NoError(t, err)
	require.Contains(t, packages, filepath.Join("/", "lib"))
}
