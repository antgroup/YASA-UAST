package main

import (
	"flag"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestCLIErrors(t *testing.T) {
	// Run the real main in a subprocess so we can check its exit status.
	if os.Getenv("UAST4GO_TEST_CLI") == "1" {
		os.Args = append([]string{"uast4go"}, flag.Args()...)
		flag.CommandLine = flag.NewFlagSet(os.Args[0], flag.ExitOnError)
		main()
		return
	}

	root := t.TempDir()
	input := filepath.Join(root, "input.go")
	output := filepath.Join(root, "previous.json")
	if err := os.WriteFile(input, []byte("package demo"), 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(output, []byte("previous"), 0644); err != nil {
		t.Fatal(err)
	}

	check := func(args ...string) {
		t.Helper()
		cmd := exec.Command(os.Args[0], append([]string{"-test.run=^TestCLIErrors$", "--"}, args...)...)
		cmd.Env = append(os.Environ(), "UAST4GO_TEST_CLI=1")
		var stderr strings.Builder
		cmd.Stderr = &stderr
		stdout, err := cmd.Output()
		if err == nil || len(stdout) != 0 || !strings.HasPrefix(stderr.String(), "uast4go:") {
			t.Fatalf("%v: err=%v stdout=%q stderr=%q", args, err, stdout, stderr.String())
		}
	}

	check("-rootDir", root)
	check("-rootDir", root, "-output", root)
	check("-single", "-rootDir", input, "-output", root)
	check("-rootDir", filepath.Join(root, "missing"), "-output", output)
	if err := os.WriteFile(input, []byte("package demo\nfunc bad("), 0644); err != nil {
		t.Fatal(err)
	}
	check("-rootDir", root, "-output", output)
	check("-single", "-rootDir", input, "-output", output)
	if data, err := os.ReadFile(output); err != nil || string(data) != "previous" {
		t.Fatalf("parse failure changed the output: %q, %v", data, err)
	}
}
