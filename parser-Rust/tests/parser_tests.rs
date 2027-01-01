use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

use serde_json::{json, Value};

fn bin_path() -> &'static str {
    env!("CARGO_BIN_EXE_uast4rs")
}

fn manifest_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).to_path_buf()
}

fn fixture_dir() -> PathBuf {
    manifest_dir().join("tests").join("fixtures")
}

fn temp_path(prefix: &str, ext: &str) -> PathBuf {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    std::env::temp_dir().join(format!(
        "uast4rs-test-{}-{}-{}.{}",
        prefix,
        std::process::id(),
        nanos,
        ext
    ))
}

fn run_parser(args: &[&str]) -> (bool, String, String) {
    let out = Command::new(bin_path())
        .args(args)
        .output()
        .expect("failed to run uast4rs binary");
    (
        out.status.success(),
        String::from_utf8_lossy(&out.stdout).to_string(),
        String::from_utf8_lossy(&out.stderr).to_string(),
    )
}

fn parse_json_file(path: &Path) -> Value {
    let text = fs::read_to_string(path).expect("output JSON not written");
    serde_json::from_str(&text).expect("output is not valid JSON")
}

fn canonical(path: &Path) -> PathBuf {
    fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
}

fn walk_nodes<'a>(node: &'a Value, out: &mut Vec<&'a Value>) {
    match node {
        Value::Object(map) => {
            if map.contains_key("type") {
                out.push(node);
            }
            for (k, v) in map {
                if k != "parent" {
                    walk_nodes(v, out);
                }
            }
        }
        Value::Array(arr) => {
            for item in arr {
                walk_nodes(item, out);
            }
        }
        _ => {}
    }
}

fn all_nodes(root: &Value) -> Vec<&Value> {
    let mut out = Vec::new();
    walk_nodes(root, &mut out);
    out
}

fn find_nodes<'a>(root: &'a Value, ty: &str) -> Vec<&'a Value> {
    all_nodes(root)
        .into_iter()
        .filter(|n| n.get("type").and_then(Value::as_str) == Some(ty))
        .collect()
}

fn find_function<'a>(cu: &'a Value, name: &str) -> &'a Value {
    find_nodes(cu, "FunctionDefinition")
        .into_iter()
        .find(|f| {
            f.get("id")
                .and_then(|id| id.get("name"))
                .and_then(Value::as_str)
                == Some(name)
        })
        .unwrap_or_else(|| panic!("function {} not found", name))
}

fn assert_all_nodes_have_valid_loc(cu: &Value) {
    let mut bad = Vec::new();
    for node in all_nodes(cu) {
        let ty = node.get("type").and_then(Value::as_str).unwrap_or("?");
        let loc = node.get("loc");
        let ok = loc.is_some()
            && loc
                .and_then(|l| l.get("sourcefile"))
                .and_then(Value::as_str)
                .map(|s| !s.is_empty())
                .unwrap_or(false)
            && ["start", "end"].iter().all(|key| {
                let p = loc.and_then(|l| l.get(key));
                p.and_then(|p| p.get("line"))
                    .and_then(Value::as_u64)
                    .map(|v| v >= 1)
                    .unwrap_or(false)
                    && p.and_then(|p| p.get("column"))
                        .and_then(Value::as_u64)
                        .map(|v| v >= 1)
                        .unwrap_or(false)
            });
        if !ok {
            bad.push(format!("{}: {:?}", ty, loc));
        }
    }
    assert!(
        bad.is_empty(),
        "invalid loc nodes: {:?}",
        &bad[..bad.len().min(5)]
    );
}

fn assert_no_unsupported(cu: &Value) {
    let unsupported: Vec<&Value> = all_nodes(cu)
        .into_iter()
        .filter(|n| n["_meta"]["unsupported"] == true)
        .collect();
    assert!(
        unsupported.is_empty(),
        "unexpected unsupported nodes: {:?}",
        unsupported
    );
}

fn find_var_decl<'a>(scope: &'a Value, name: &str) -> &'a Value {
    find_nodes(scope, "VariableDeclaration")
        .into_iter()
        .find(|v| {
            v.get("id")
                .and_then(|id| id.get("name"))
                .and_then(Value::as_str)
                == Some(name)
        })
        .unwrap_or_else(|| panic!("variable {} not found", name))
}

#[test]
fn single_file_outputs_compile_unit_and_loc_codepoints() {
    let input = canonical(&fixture_dir().join("non_ascii.rs"));
    let out_path = temp_path("single", "json");
    let (ok, _stdout, stderr) = run_parser(&[
        "--rootDir",
        &input.to_string_lossy(),
        "--output",
        &out_path.to_string_lossy(),
        "--singleFileParse",
    ]);
    assert!(ok, "uast4rs single failed: {}", stderr);
    let data = parse_json_file(&out_path);
    let _ = fs::remove_file(&out_path);

    assert_eq!(data["type"], "CompileUnit");
    assert_eq!(data["language"], "rust");
    assert_eq!(data["version"], "0.1.64");
    assert_eq!(data["loc"]["sourcefile"], input.to_string_lossy().as_ref());
    assert_eq!(data["_meta"]["columnUnit"], "unicode_codepoint");
    assert_eq!(data["_meta"]["isSingle"], true);
    assert_eq!(data["_meta"]["crateName"], "__single__");
    assert_eq!(data["_meta"]["modulePath"], "crate");
    assert_eq!(data["_meta"]["edition"], "2021");
    assert_eq!(data["_meta"]["editionInferred"], true);
    assert_eq!(data["_meta"]["rustSchemaVersion"], "1");

    let pkg = &data["body"][0];
    assert_eq!(pkg["type"], "PackageDeclaration");
    assert!(
        pkg.get("packageName").is_some(),
        "packageName missing: {}",
        pkg
    );
    assert!(
        pkg.get("name").is_none(),
        "legacy PackageDeclaration.name should not be emitted"
    );
    assert_eq!(pkg["packageName"]["name"], "crate");

    let text_lit = find_nodes(&data, "Literal")
        .into_iter()
        .find(|n| n["value"] == "中文😀")
        .expect("chinese/emoji literal missing");
    assert_eq!(text_lit["loc"]["start"]["line"], 2);
    assert_eq!(text_lit["loc"]["start"]["column"], 13);
    assert_eq!(text_lit["loc"]["end"]["line"], 2);
    assert_eq!(text_lit["loc"]["end"]["column"], 18);

    let t_ident = find_nodes(&data, "Identifier")
        .into_iter()
        .find(|n| n["name"] == "t")
        .expect("identifier t missing");
    assert_eq!(t_ident["loc"]["start"]["line"], 2);
    assert_eq!(t_ident["loc"]["start"]["column"], 24);

    assert_all_nodes_have_valid_loc(&data);
}

#[test]
fn project_mode_sample_fixture_mapping() {
    let project = canonical(&fixture_dir().join("sample"));
    let main_rs = canonical(&project.join("src").join("main.rs"));
    let out_path = temp_path("sample", "json");
    let (ok, _stdout, stderr) = run_parser(&[
        "--rootDir",
        &project.to_string_lossy(),
        "--output",
        &out_path.to_string_lossy(),
        "--no-cargo-metadata",
    ]);
    assert!(ok, "uast4rs project failed: {}", stderr);
    let data = parse_json_file(&out_path);
    let _ = fs::remove_file(&out_path);

    assert_eq!(data["language"], "rust");
    assert_eq!(data["uastVersion"], "0.1.64");
    assert_eq!(data["moduleName"], "sample");
    assert_eq!(data["workspace"]["metadataSource"], "dir-scan");
    assert_eq!(data["workspace"]["members"], json!(["sample"]));
    assert_eq!(data["diagnostics"], json!([]));
    assert_eq!(data["crates"]["sample"]["crateName"], "sample");
    assert_eq!(data["crates"]["sample"]["edition"], "2021");
    assert_eq!(
        data["crates"]["sample"]["targets"][0]["srcPath"],
        main_rs.to_string_lossy().as_ref()
    );

    let file_entry = &data["packageInfo"]["files"][main_rs.to_string_lossy().as_ref()];
    assert!(file_entry.is_object(), "packageInfo.files entry missing");
    assert_eq!(file_entry["packageName"], "sample");
    let cu = &file_entry["node"];
    assert_eq!(cu["type"], "CompileUnit");
    assert_eq!(cu["language"], "rust");
    assert_eq!(cu["languageVersion"], "2021");
    assert_eq!(cu["uri"], "sample");
    assert_eq!(cu["_meta"]["crateName"], "sample");
    assert_eq!(cu["_meta"]["crateDisplayName"], "sample");
    assert_eq!(cu["_meta"]["modulePath"], "sample");
    assert_eq!(cu["_meta"]["moduleName"], "sample");
    assert_eq!(cu["_meta"]["isCrateRoot"], true);
    assert_eq!(cu["_meta"]["isModRs"], false);
    assert_eq!(cu["_meta"]["isOrphan"], false);
    assert_eq!(cu["_meta"]["edition"], "2021");
    assert_eq!(cu["_meta"]["targetKinds"], json!(["bin"]));
    assert_eq!(cu["_meta"]["packageName"], "sample");
    assert_eq!(cu["_meta"]["isSingle"], false);
    assert_eq!(cu["_meta"]["editionInferred"], false);
    assert_eq!(cu["_meta"]["columnUnit"], "unicode_codepoint");
    assert_eq!(cu["_meta"]["rustSchemaVersion"], "1");

    let pkg = &cu["body"][0];
    assert_eq!(pkg["type"], "PackageDeclaration");
    assert_eq!(pkg["packageName"]["name"], "sample");
    assert!(pkg.get("name").is_none());
    assert_eq!(pkg["_meta"]["kind"], "crate");
    assert_eq!(pkg["_meta"]["crateName"], "sample");
    assert_eq!(pkg["_meta"]["modulePath"], "sample");
    assert_eq!(pkg["_meta"]["isCrateRoot"], true);

    // build_message(input: &str) -> String { format!("sh -c {}", input) }
    let build = find_function(cu, "build_message");
    assert_eq!(build["parameters"].as_array().unwrap().len(), 1);
    assert_eq!(build["parameters"][0]["variableParam"], true);
    assert_eq!(build["parameters"][0]["id"]["name"], "input");
    assert_eq!(build["parameters"][0]["varType"]["type"], "PointerType");
    assert_eq!(build["parameters"][0]["varType"]["kind"], "reference");
    assert_eq!(build["returnType"]["type"], "ScopedType");
    assert_eq!(build["returnType"]["id"]["name"], "String");
    assert_eq!(build["_meta"]["isAsync"], false);
    assert_eq!(build["_meta"]["isUnsafe"], false);
    assert_eq!(build["_meta"]["isConst"], false);
    let build_body = build["body"]["body"].as_array().unwrap();
    assert_eq!(build_body.len(), 1);
    assert_eq!(build_body[0]["type"], "ReturnStatement");
    let fmt_call = &build_body[0]["argument"];
    assert_eq!(fmt_call["type"], "CallExpression");
    assert_eq!(fmt_call["_meta"]["isMacro"], true);
    assert_eq!(fmt_call["_meta"]["macroPath"], "format");
    assert_eq!(fmt_call["_meta"]["formatString"], "sh -c {}");
    assert_eq!(fmt_call["arguments"].as_array().unwrap().len(), 2);
    assert_eq!(fmt_call["arguments"][0]["value"], "sh -c {}");
    assert_eq!(fmt_call["arguments"][1]["name"], "input");

    // main: args source -> format! -> Command chain, implicit capture, println!
    let main_fn = find_function(cu, "main");
    let main_nodes = all_nodes(main_fn);
    let call_meta = |pred: &dyn Fn(&Value) -> bool| -> bool {
        main_nodes
            .iter()
            .any(|n| n["type"] == "CallExpression" && pred(n))
    };
    assert!(call_meta(
        &|n| n["_meta"]["rustPath"] == "std::env::args" && n["_meta"]["isPathCall"] == true
    ));
    assert!(call_meta(
        &|n| n["_meta"]["isMethodCall"] == true && n["_meta"]["rustMethod"] == "nth"
    ));
    assert!(call_meta(
        &|n| n["_meta"]["isMethodCall"] == true && n["_meta"]["rustMethod"] == "unwrap_or_default"
    ));
    assert!(call_meta(&|n| n["_meta"]["rustPath"]
        == "std::process::Command::new"
        && n["_meta"]["isPathCall"] == true));
    assert!(call_meta(
        &|n| n["_meta"]["isMethodCall"] == true && n["_meta"]["rustMethod"] == "arg"
    ));
    assert!(call_meta(
        &|n| n["_meta"]["isMethodCall"] == true && n["_meta"]["rustMethod"] == "output"
    ));
    assert!(call_meta(
        &|n| n["_meta"]["isMacro"] == true && n["_meta"]["macroPath"] == "println"
    ));
    assert!(call_meta(&|n| n["_meta"]["rustPath"] == "build_message"));

    let template = find_var_decl(main_fn, "template");
    let template_args = template["init"]["arguments"].as_array().unwrap();
    assert!(
        template_args.iter().any(|a| a["type"] == "Identifier"
            && a["name"] == "input"
            && a["_meta"]["implicit"] == true),
        "implicit format capture missing: {:?}",
        template
    );
    let cmd_var = find_var_decl(main_fn, "cmd");
    assert_eq!(cmd_var["init"]["_meta"]["formatString"], "sh -c {}");
    let input_var = find_var_decl(main_fn, "input");
    assert_eq!(input_var["_meta"]["isLet"], true);
    assert_eq!(input_var["init"]["type"], "CallExpression");

    // every node in the fixture maps without fallback Noop
    assert_no_unsupported(cu);
    assert_all_nodes_have_valid_loc(cu);
    assert!(
        !project.join("target").exists(),
        "parser must not create target/"
    );
}

#[test]
fn project_mode_cargo_metadata_on_temp_copy() {
    let source_project = canonical(&fixture_dir().join("sample"));
    let tmp = temp_path("cargo-meta", "dir");
    fs::create_dir_all(tmp.join("src")).unwrap();
    fs::copy(source_project.join("Cargo.toml"), tmp.join("Cargo.toml")).unwrap();
    fs::copy(source_project.join("src/main.rs"), tmp.join("src/main.rs")).unwrap();
    let out_path = temp_path("cargo-meta-out", "json");

    let (ok, _stdout, stderr) = run_parser(&[
        "--rootDir",
        &tmp.to_string_lossy(),
        "--output",
        &out_path.to_string_lossy(),
    ]);
    assert!(ok, "uast4rs metadata mode failed: {}", stderr);
    let data = parse_json_file(&out_path);
    let _ = fs::remove_file(&out_path);

    assert_eq!(data["workspace"]["metadataSource"], "cargo-metadata");
    assert_eq!(data["moduleName"], "sample");
    assert_eq!(data["diagnostics"], json!([]));
    assert!(
        !tmp.join("target").exists(),
        "cargo metadata mode must not create target/"
    );
    let main_rs = canonical(&tmp.join("src/main.rs"));
    assert!(
        data["packageInfo"]["files"][main_rs.to_string_lossy().as_ref()].is_object(),
        "file missing: {}",
        main_rs.display()
    );
    let cu = &data["packageInfo"]["files"][main_rs.to_string_lossy().as_ref()]["node"];
    assert_eq!(cu["body"][0]["packageName"]["name"], "sample");
    assert_no_unsupported(cu);
    assert_all_nodes_have_valid_loc(cu);
    let _ = fs::remove_dir_all(&tmp);
}

#[test]
fn project_mode_explicit_metadata_file() {
    let project = canonical(&fixture_dir().join("sample"));
    let main_rs = canonical(&project.join("src/main.rs"));
    let manifest = canonical(&project.join("Cargo.toml"));
    let metadata_path = temp_path("metadata", "json");
    let pkg_id = format!("path+file://{}#sample@0.1.0", project.display());
    let metadata = json!({
        "workspace_root": project.to_string_lossy(),
        "workspace_members": [pkg_id],
        "workspace_default_members": [pkg_id],
        "packages": [{
            "id": pkg_id,
            "name": "sample",
            "version": "0.1.0",
            "edition": "2021",
            "manifest_path": manifest.to_string_lossy(),
            "targets": [{
                "kind": ["bin"],
                "crate_types": ["bin"],
                "name": "sample",
                "src_path": main_rs.to_string_lossy(),
                "edition": "2021"
            }],
            "dependencies": []
        }]
    });
    fs::write(&metadata_path, metadata.to_string()).unwrap();
    let out_path = temp_path("metadata-out", "json");
    let (ok, _stdout, stderr) = run_parser(&[
        "--rootDir",
        &project.to_string_lossy(),
        "--output",
        &out_path.to_string_lossy(),
        "--metadata",
        &metadata_path.to_string_lossy(),
    ]);
    assert!(ok, "uast4rs --metadata failed: {}", stderr);
    let data = parse_json_file(&out_path);
    let _ = fs::remove_file(&out_path);
    let _ = fs::remove_file(&metadata_path);

    assert!(data["workspace"]["metadataSource"]
        .as_str()
        .unwrap_or("")
        .starts_with("metadata-file:"));
    assert_eq!(data["crates"]["sample"]["crateName"], "sample");
    assert_eq!(data["diagnostics"], json!([]));
    assert!(data["packageInfo"]["files"][main_rs.to_string_lossy().as_ref()].is_object());
}

#[test]
fn syntax_error_is_isolated_and_no_target_created() {
    let tmp = temp_path("error-isolation", "dir");
    fs::create_dir_all(&tmp).unwrap();
    fs::write(
        tmp.join("good.rs"),
        "fn good() {\n    let x = format!(\"{}\", 1);\n    println!(\"{}\", x);\n}\n",
    )
    .unwrap();
    fs::write(tmp.join("broken.rs"), "fn broken( { let x = ; }\n").unwrap();
    let out_path = temp_path("error-isolation-out", "json");

    let (ok, _stdout, stderr) = run_parser(&[
        "--rootDir",
        &tmp.to_string_lossy(),
        "--output",
        &out_path.to_string_lossy(),
        "--no-cargo-metadata",
    ]);
    assert!(
        ok,
        "project with one broken file should still succeed: {}",
        stderr
    );
    let data = parse_json_file(&out_path);
    let _ = fs::remove_file(&out_path);
    let _ = fs::remove_dir_all(&tmp);

    assert_eq!(data["packageInfo"]["files"].as_object().unwrap().len(), 2);
    let diagnostics = data["diagnostics"].as_array().unwrap();
    assert!(
        diagnostics
            .iter()
            .any(|d| d["level"] == "error"
                && d["file"].as_str().unwrap_or("").ends_with("broken.rs")),
        "missing broken.rs diagnostic: {:?}",
        diagnostics
    );
    let files = data["packageInfo"]["files"].as_object().unwrap();
    let (good_path, good_entry) = files
        .iter()
        .find(|(k, _)| k.ends_with("good.rs"))
        .expect("good.rs missing");
    let (broken_path, broken_entry) = files
        .iter()
        .find(|(k, _)| k.ends_with("broken.rs"))
        .expect("broken.rs missing");
    assert_eq!(
        good_entry["node"]["_meta"]["columnUnit"],
        "unicode_codepoint"
    );
    assert!(!find_nodes(&good_entry["node"], "FunctionDefinition").is_empty());
    assert_eq!(broken_entry["node"]["_meta"]["parseError"], true);
    assert_eq!(
        broken_entry["node"]["body"][0]["type"],
        "PackageDeclaration"
    );
    assert!(
        broken_entry["node"]["body"][0]["packageName"]["name"]
            .as_str()
            .unwrap_or("")
            .ends_with("::broken"),
        "unexpected broken module path: {}",
        broken_entry["node"]["body"][0]["packageName"]["name"]
    );
    let _ = good_path;
    let _ = broken_path;
    assert!(!tmp.exists());
}

#[test]
fn single_file_cli_accepts_python_style_flags() {
    let input = canonical(&fixture_dir().join("non_ascii.rs"));
    let out_path = temp_path("cli-flags", "json");
    let (ok, _stdout, stderr) = run_parser(&[
        &format!("--rootDir={}", input.display()),
        &format!("--output={}", out_path.display()),
        "--singleFileParse=true",
        "-j2",
        "-v",
    ]);
    assert!(ok, "uast4rs python-style CLI failed: {}", stderr);
    let data = parse_json_file(&out_path);
    let _ = fs::remove_file(&out_path);
    assert_eq!(data["type"], "CompileUnit");
    assert_eq!(data["language"], "rust");
    assert_eq!(data["_meta"]["isSingle"], true);
    assert!(
        stderr.contains("uast4rs: parsing"),
        "verbose output missing: {}",
        stderr
    );
}

#[test]
fn single_file_minimal_use_and_inline_mod_mapping() {
    let input = temp_path("use-mod", "rs");
    fs::write(
        &input,
        "use std::process::Command;\n\nmod helper {\n    fn f() {}\n}\n\nfn main() {\n    let _ = Command::new(\"echo\");\n}\n",
    )
    .unwrap();
    let out_path = temp_path("use-mod-out", "json");
    let (ok, _stdout, stderr) = run_parser(&[
        "--rootDir",
        &input.to_string_lossy(),
        "--output",
        &out_path.to_string_lossy(),
        "--singleFileParse",
    ]);
    assert!(ok, "uast4rs single use/mod failed: {}", stderr);
    let data = parse_json_file(&out_path);
    let _ = fs::remove_file(&out_path);
    let _ = fs::remove_file(&input);

    let use_var = find_nodes(&data, "VariableDeclaration")
        .into_iter()
        .find(|v| v["_meta"]["isUse"] == true)
        .expect("use mapping missing");
    assert_eq!(use_var["_meta"]["usePath"], "std::process::Command");
    assert_eq!(use_var["init"]["type"], "ImportExpression");
    assert_eq!(use_var["init"]["from"]["value"], "std::process");
    assert_eq!(use_var["init"]["imported"]["name"], "Command");
    assert_eq!(use_var["init"]["local"]["name"], "Command");

    let mod_node = find_nodes(&data, "ScopedStatement")
        .into_iter()
        .find(|n| n["_meta"]["isModule"] == true)
        .expect("inline mod mapping missing");
    assert_eq!(mod_node["_meta"]["external"], false);
    assert_eq!(mod_node["_meta"]["modulePath"], "crate::helper");
    assert_eq!(mod_node["id"]["name"], "helper");
    assert!(find_nodes(mod_node, "FunctionDefinition")
        .iter()
        .any(|f| f["id"]["name"] == "f"));
    assert_all_nodes_have_valid_loc(&data);
}
