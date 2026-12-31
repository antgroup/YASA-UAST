package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestReadModuleName(t *testing.T) {
	path := filepath.Join(t.TempDir(), "go.mod")
	for _, tc := range []struct {
		name, contents, want string
	}{
		{"plain", "module example.org/demo\n", "example.org/demo"},
		{"indented", "\tmodule\texample.org/demo\r\n", "example.org/demo"},
		{"comment", "module example.org/demo // main module\n", "example.org/demo"},
		{"quoted", "module \"example.org/demo/v2\"", "example.org/demo/v2"},
		{"prefix", "modulepath ignored\nmodule example.org/demo", "example.org/demo"},
		{"missing", "// module example.org/demo\ngo 1.22\n", ""},
		{"unterminated", "module \"example.org/demo", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if err := os.WriteFile(path, []byte(tc.contents), 0644); err != nil {
				t.Fatal(err)
			}
			got, err := readModuleName(path)
			if got != tc.want || (err != nil) != (tc.want == "") {
				t.Fatalf("readModuleName() = %q, %v; want %q", got, err, tc.want)
			}
		})
	}
}
