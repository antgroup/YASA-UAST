//! Minimal Cargo workspace metadata loading.
//!
//! Prefers `cargo metadata --no-deps --format-version 1 --offline` (read-only
//! manifest inspection; never builds target code). Falls back to a minimal
//! directory scan when metadata is disabled or unavailable.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use serde_json::Value;

#[derive(Clone, Debug)]
pub struct TargetMeta {
    pub kinds: Vec<String>,
    pub name: String,
    pub src_path: PathBuf,
    pub edition: Option<String>,
}

#[derive(Clone, Debug)]
pub struct CrateMeta {
    pub package_name: String,
    pub crate_name: String,
    pub version: String,
    pub edition: String,
    pub manifest_path: Option<PathBuf>,
    pub targets: Vec<TargetMeta>,
}

#[derive(Clone, Debug)]
pub struct WorkspaceMeta {
    pub root: PathBuf,
    pub members: Vec<String>,
    pub default_members: Vec<String>,
    pub metadata_source: String,
    pub crates: Vec<CrateMeta>,
    pub fallback_reason: Option<String>,
}

fn normalize_crate_name(name: &str) -> String {
    name.replace('-', "_")
}

fn path_or_default(value: Option<&str>, fallback: &Path) -> PathBuf {
    match value {
        Some(s) if !s.is_empty() => {
            let p = PathBuf::from(s);
            if p.is_absolute() {
                p
            } else {
                fallback.join(p)
            }
        }
        _ => fallback.to_path_buf(),
    }
}

fn canonical_or_self(path: &Path) -> PathBuf {
    fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
}

fn package_name_from_id(id: &str) -> Option<String> {
    let (_, rest) = id.split_once('#')?;
    let name = rest.split_once('@').map(|(n, _)| n).unwrap_or(rest);
    if name.is_empty() {
        None
    } else {
        Some(name.to_string())
    }
}

fn parse_metadata_json(
    data: &Value,
    root_dir: &Path,
    source: String,
) -> Result<WorkspaceMeta, String> {
    let ws_root = data
        .get("workspace_root")
        .and_then(Value::as_str)
        .map(PathBuf::from)
        .unwrap_or_else(|| root_dir.to_path_buf());
    let ws_root = canonical_or_self(&ws_root);

    let packages = data
        .get("packages")
        .and_then(Value::as_array)
        .ok_or_else(|| "cargo metadata has no packages array".to_string())?;

    let mut id_to_name: Vec<(String, String)> = Vec::new();
    for pkg in packages {
        let name = pkg
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or("__unknown_crate__")
            .to_string();
        if let Some(id) = pkg.get("id").and_then(Value::as_str) {
            id_to_name.push((id.to_string(), name));
        }
    }

    let members = metadata_member_names(data.get("workspace_members"), &id_to_name, packages);
    let default_members =
        metadata_member_names(data.get("workspace_default_members"), &id_to_name, packages);

    let mut crates = Vec::new();
    for pkg in packages {
        let package_name = pkg
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or("__unknown_crate__")
            .to_string();
        let version = pkg
            .get("version")
            .and_then(Value::as_str)
            .unwrap_or("0.0.0")
            .to_string();
        let edition = pkg
            .get("edition")
            .and_then(Value::as_str)
            .unwrap_or("2021")
            .to_string();
        let manifest_path = pkg
            .get("manifest_path")
            .and_then(Value::as_str)
            .map(PathBuf::from);
        let manifest_dir = manifest_path
            .as_deref()
            .and_then(Path::parent)
            .map(Path::to_path_buf)
            .unwrap_or_else(|| ws_root.clone());

        let mut targets = Vec::new();
        if let Some(arr) = pkg.get("targets").and_then(Value::as_array) {
            for target in arr {
                let kinds: Vec<String> = target
                    .get("kind")
                    .and_then(Value::as_array)
                    .map(|ks| {
                        ks.iter()
                            .filter_map(Value::as_str)
                            .map(str::to_string)
                            .collect()
                    })
                    .unwrap_or_default();
                let name = target
                    .get("name")
                    .and_then(Value::as_str)
                    .unwrap_or(&package_name)
                    .to_string();
                let Some(src_str) = target.get("src_path").and_then(Value::as_str) else {
                    continue;
                };
                let src_path = path_or_default(Some(src_str), &manifest_dir);
                let target_edition = target
                    .get("edition")
                    .and_then(Value::as_str)
                    .map(str::to_string);
                targets.push(TargetMeta {
                    kinds,
                    name,
                    src_path: canonical_or_self(&src_path),
                    edition: target_edition,
                });
            }
        }
        crates.push(CrateMeta {
            crate_name: normalize_crate_name(&package_name),
            package_name,
            version,
            edition,
            manifest_path,
            targets,
        });
    }
    crates.sort_by(|a, b| a.package_name.cmp(&b.package_name));

    Ok(WorkspaceMeta {
        root: ws_root,
        members,
        default_members,
        metadata_source: source,
        crates,
        fallback_reason: None,
    })
}

fn metadata_member_names(
    value: Option<&Value>,
    id_to_name: &[(String, String)],
    packages: &[Value],
) -> Vec<String> {
    let mut out = Vec::new();
    if let Some(arr) = value.and_then(Value::as_array) {
        for item in arr {
            if let Some(id) = item.as_str() {
                if let Some((_, name)) = id_to_name.iter().find(|(key, _)| key == id) {
                    out.push(name.clone());
                } else if let Some(name) = package_name_from_id(id) {
                    out.push(name);
                }
            }
        }
    }
    if out.is_empty() {
        out = packages
            .iter()
            .filter_map(|p| p.get("name").and_then(Value::as_str).map(str::to_string))
            .collect();
    }
    out.sort();
    out.dedup();
    out
}

fn dir_scan_workspace(root_dir: &Path, reason: Option<String>) -> WorkspaceMeta {
    let root = canonical_or_self(root_dir);
    let dir_name = root
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("__unknown_crate__")
        .to_string();
    let crate_name = normalize_crate_name(&dir_name);
    let manifest_path = root.join("Cargo.toml");
    let manifest_path = if manifest_path.is_file() {
        Some(manifest_path)
    } else {
        None
    };

    let mut targets = Vec::new();
    let main_rs = root.join("src/main.rs");
    if main_rs.is_file() {
        targets.push(TargetMeta {
            kinds: vec!["bin".to_string()],
            name: crate_name.clone(),
            src_path: canonical_or_self(&main_rs),
            edition: Some("2021".to_string()),
        });
    }
    let lib_rs = root.join("src/lib.rs");
    if lib_rs.is_file() {
        targets.push(TargetMeta {
            kinds: vec!["lib".to_string()],
            name: crate_name.clone(),
            src_path: canonical_or_self(&lib_rs),
            edition: Some("2021".to_string()),
        });
    }

    WorkspaceMeta {
        root,
        members: vec![dir_name.clone()],
        default_members: vec![dir_name.clone()],
        metadata_source: "dir-scan".to_string(),
        crates: vec![CrateMeta {
            package_name: dir_name,
            crate_name,
            version: "0.0.0".to_string(),
            edition: "2021".to_string(),
            manifest_path,
            targets,
        }],
        fallback_reason: reason,
    }
}

fn run_cargo_metadata(root_dir: &Path) -> Result<Value, String> {
    let output = Command::new("cargo")
        .args([
            "metadata",
            "--no-deps",
            "--format-version",
            "1",
            "--offline",
        ])
        .current_dir(root_dir)
        .output()
        .map_err(|e| format!("failed to invoke cargo metadata: {}", e))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("cargo metadata failed: {}", stderr.trim()));
    }
    serde_json::from_slice(&output.stdout)
        .map_err(|e| format!("failed to parse cargo metadata JSON: {}", e))
}

/// Load workspace metadata from `--metadata` file, cargo metadata (unless
/// disabled), or minimal directory-scan fallback. Never builds target code.
pub fn load_workspace(
    root_dir: &Path,
    metadata_file: Option<&Path>,
    no_cargo_metadata: bool,
) -> WorkspaceMeta {
    if let Some(path) = metadata_file {
        match fs::read_to_string(path)
            .map_err(|e| format!("failed to read metadata {}: {}", path.display(), e))
            .and_then(|text| {
                serde_json::from_str::<Value>(&text)
                    .map_err(|e| format!("failed to parse metadata {}: {}", path.display(), e))
            }) {
            Ok(data) => {
                let source = format!("metadata-file:{}", path.display());
                match parse_metadata_json(&data, root_dir, source) {
                    Ok(ws) => return ws,
                    Err(e) => {
                        return dir_scan_workspace(root_dir, Some(e));
                    }
                }
            }
            Err(e) => return dir_scan_workspace(root_dir, Some(e)),
        }
    }

    if !no_cargo_metadata {
        match run_cargo_metadata(root_dir) {
            Ok(data) => match parse_metadata_json(&data, root_dir, "cargo-metadata".to_string()) {
                Ok(ws) => return ws,
                Err(e) => return dir_scan_workspace(root_dir, Some(e)),
            },
            Err(e) => return dir_scan_workspace(root_dir, Some(e)),
        }
    }

    dir_scan_workspace(root_dir, None)
}

/// Single-file edition fallback: default edition 2021 (inferred).
pub fn default_single_edition() -> (&'static str, bool) {
    ("2021", true)
}
