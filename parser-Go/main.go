package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"strings"
	"uast4go/uast"
)

// parsePackage returns all files in a directory. The name is empty when
// multiple packages (typically p and p_test) share the directory.
func parsePackage(dir string, fset *token.FileSet) (packageName string, files map[string]*ast.File, err error) {
	pkgs, err := parser.ParseDir(fset, dir, func(info os.FileInfo) bool {
		// 只处理 Go 源文件
		return !info.IsDir() && strings.HasSuffix(info.Name(), ".go")
	}, 0)
	if err != nil {
		return "", nil, err
	}

	if len(pkgs) == 0 {
		return "", nil, fmt.Errorf("no packages found in directory %s", dir)
	}

	if len(pkgs) == 1 {
		for name, pkg := range pkgs {
			return name, pkg.Files, nil
		}
	}
	files = make(map[string]*ast.File)
	for _, pkg := range pkgs {
		for path, file := range pkg.Files {
			files[path] = file
		}
	}
	return "", files, nil
}

// readModuleName reads the module name from the go.mod file.
func readModuleName(modFilePath string) (string, error) {
	content, err := os.ReadFile(modFilePath)
	if err != nil {
		return "", err
	}
	lines := strings.Split(string(content), "\n")
	for _, line := range lines {
		if strings.HasPrefix(line, "module") {
			fields := strings.Fields(line)
			if len(fields) == 2 {
				return fields[1], nil
			}
		}
	}
	return "", fmt.Errorf("module directive not found in %s", modFilePath)
}

type Output struct {
	PackageInfo *uast.PackagePathInfo `json:"packageInfo"`
	ModuleName  string                `json:"moduleName"`
	GoModPath   string                `json:"goModPath"`
	NumOfGoMod  int                   `json:"numOfGoMod"`
}

func main() {
	var rootDir string
	var singleFileParse bool
	var output string
	flag.StringVar(&rootDir, "rootDir", "", "The root directory of the Go project")
	flag.BoolVar(&singleFileParse, "single", false, "is single file parse")
	flag.StringVar(&output, "output", "", "The output path of Go UAST")
	flag.Parse()

	if singleFileParse {
		parseSingleFile(rootDir, output)
	} else {
		parseGoModule(rootDir, output)
	}
}

func parseSingleFile(file string, output string) {
	// FileSet needed for parsing
	fset := token.NewFileSet()
	f, err := parser.ParseFile(fset, file, nil, parser.DeclarationErrors)
	if err != nil {
		panic(err)
	}
	pkg := &ast.Package{
		Name:    "__single__",
		Scope:   nil,
		Imports: nil,
		Files:   make(map[string]*ast.File),
	}
	pkg.Files[file] = f
	packages := make(map[string]*ast.Package)
	packages["__single__"] = pkg

	buildAndPrint("__single_module__", packages, fset, output, "", 0)
}

func parseGoModule(rootDir string, output string) {
	// FileSet needed for parsing
	fset := token.NewFileSet()
	var moduleName string
	// Read the module name from go.mod
	// Find the go.mod file
	goModPaths, err := findAllGoMod(rootDir)
	if err != nil {
		moduleName = "__unknown_module__"
	} else {
		name, _ := readModuleName(goModPaths[0])
		moduleName = name
	}

	packages, _ := preparePackage(moduleName, rootDir, fset)
	//if err != nil {
	//	panic(err)
	//}
	//默认取找到的第一个go.mod
	firstGoModPath := ""
	if goModPaths != nil {
		firstGoModPath = goModPaths[0]
	}
	buildAndPrint(moduleName, packages, fset, output, firstGoModPath, len(goModPaths))
}

// findGoMod searches for a go.mod file starting from dir and recursing into subdirectories if not found
func findAllGoMod(dir string) ([]string, error) {
	if strings.Contains(dir, "/vendor") {
		return nil, fmt.Errorf("find vendor")
	}
	const goModFileName = "go.mod"

	var paths []string

	// Check if go.mod exists in the current directory
	goModPath := filepath.Join(dir, goModFileName)
	if _, err := os.Stat(goModPath); err == nil {
		paths = append(paths, goModPath)
	}

	// If not found, recurse into subdirectories
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}

	for _, entry := range entries {
		if entry.IsDir() {
			subDir := filepath.Join(dir, entry.Name())
			subPaths, err := findAllGoMod(subDir)
			if err == nil && len(subPaths) > 0 {
				paths = append(paths, subPaths...)
			}
		}
	}
	if paths != nil {
		return paths, nil
	} else {
		return nil, fmt.Errorf("not found go.mod")
	}
}

func buildAndPrint(moduleName string, packages map[string]*ast.Package, fset *token.FileSet, outputPath string, goModPath string, numOfGoMod int) {
	packageInfo := buildPackage(moduleName, packages, fset)
	output := &Output{
		PackageInfo: packageInfo,
		ModuleName:  moduleName,
		GoModPath:   goModPath,
		NumOfGoMod:  numOfGoMod,
	}
	//jsonBytes, err := json.MarshalIndent(output, "", "  ")
	//if err != nil {
	//	log.Fatalf("JSON marshaling failed: %s", err)
	//}
	file, err := os.Create(outputPath)
	if err != nil {
		fmt.Println("无法创建文件:", err)
		return
	}
	defer file.Close()

	encoder := json.NewEncoder(file)
	if err := encoder.Encode(output); err != nil {
		fmt.Println("编码失败:", err)
		return
	}
	// jsonBytes是一个字节切片，可以转为字符串输出
	//jsonString := string(jsonBytes)
	//fmt.Println(jsonString)
}

func preparePackage(moduleName string, rootDir string, fset *token.FileSet) (map[string]*ast.Package, error) {
	//// Read the module name from go.mod
	//moduleName, err := readModuleName(filepath.Join(rootDir, "go.mod"))
	//if err != nil {
	//	return nil, err
	//}

	// Map to store package path to package
	packages := make(map[string]*ast.Package)

	// Walk the directory tree
	err := filepath.Walk(rootDir, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}

		// We're only interested in directories
		if !info.IsDir() || !ContainsGoFiles(path) || strings.Contains(path, "/vendor") {
			return nil
		}

		// Skip the .git folder and any other dot folders
		if strings.HasPrefix(info.Name(), ".") {
			return filepath.SkipDir
		}

		// Parse the package in the directory
		packageName, files, err := parsePackage(path, fset)
		if err != nil {
			return err
		}

		// Construct the full package import path
		relativePath, _ := filepath.Rel(rootDir, path)
		packagePath := filepath.Join("/", relativePath)

		if !strings.HasPrefix(packagePath, "/vendor") {
			// Store the package in the map
			packages[packagePath] = &ast.Package{
				Name:  packageName,
				Files: files,
			}
		}

		return nil
	})

	if err != nil {
		return nil, err
	}
	return packages, nil
}

func buildPackage(moduleName string, packages map[string]*ast.Package, fset *token.FileSet) *uast.PackagePathInfo {
	b := uast.NewUASTBuilder(moduleName, packages, fset)
	b.Build()
	return b.GetResult()
}

func ContainsGoFiles(dir string) bool {
	list, err := os.ReadDir(dir)
	if err != nil {
		return false
	}
	flag := false
	for _, d := range list {
		if strings.HasSuffix(d.Name(), ".go") {
			flag = true
		}
	}
	return flag
}
