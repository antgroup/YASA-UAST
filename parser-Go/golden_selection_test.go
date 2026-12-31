package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestGoldenSelection(t *testing.T) {
	dir := t.TempDir()
	makeExample := func(folder string) string {
		t.Helper()
		path := filepath.Join(dir, folder, "sample.go")
		if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte("package demo\nvar Answer = 42\n"), 0644); err != nil {
			t.Fatal(err)
		}
		return path + ".json"
	}
	first := makeExample("one")
	second := makeExample("two")
	if err := os.WriteFile(second, []byte("stale"), 0644); err != nil {
		t.Fatal(err)
	}
	checkSecond := func() {
		t.Helper()
		if data, err := os.ReadFile(second); err != nil || string(data) != "stale" {
			t.Fatalf("unselected golden changed: %q, %v", data, err)
		}
	}
	if err := refreshGolden(t, dir, "", false); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"sample.go", "one/typo.go", "../sample.go"} {
		if err := refreshGolden(t, dir, name, true); err == nil {
			t.Fatalf("unexpected match for %s", name)
		}
	}
	if _, err := os.Stat(first); !os.IsNotExist(err) {
		t.Fatalf("unexpected output before selection: %v", err)
	}
	checkSecond()

	if err := refreshGolden(t, dir, "one/sample.go", true); err != nil {
		t.Fatal(err)
	}
	if data, err := os.ReadFile(first); err != nil || !json.Valid(data) {
		t.Fatalf("expected valid golden: %v", err)
	}
	checkSecond()

	stamp := time.Unix(1000000000, 0)
	if err := os.Chtimes(first, stamp, stamp); err != nil {
		t.Fatal(err)
	}
	if err := refreshGolden(t, dir, "", true); err != nil {
		t.Fatal(err)
	}
	if info, err := os.Stat(first); err != nil || !info.ModTime().Equal(stamp) {
		t.Fatalf("unchanged golden rewritten: %v", err)
	}
	if data, err := os.ReadFile(second); err != nil || !json.Valid(data) {
		t.Fatalf("expected stale golden to be updated: %v", err)
	}
}
