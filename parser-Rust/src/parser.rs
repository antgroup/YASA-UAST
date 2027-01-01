//! Minimal Rust AST -> UAST mapping.
//!
//! Currently maps: CompileUnit, PackageDeclaration (`packageName`),
//! FunctionDefinition, VariableDeclaration (`let`/params), literals,
//! identifiers/paths, member/method/path calls, format!/println! calls, simple
//! return/expression statements, minimal use/mod mapping, loc (1-based Unicode
//! code point columns) and minimal `_meta`. Unsupported constructs become Noop
//! placeholders; this parser never builds or executes target code.

use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use proc_macro2::{Span, TokenStream, TokenTree};
use quote::ToTokens;
use serde_json::{json, Map, Value};
use syn::spanned::Spanned;
use syn::{
    Attribute, BinOp, Block, Expr, ExprCall, ExprMethodCall, FnArg, GenericArgument, Item, ItemFn,
    ItemMod, ItemUse, Lit, LocalInit, Member, Meta, Pat, PathArguments, ReturnType, Stmt, Type,
    UnOp, UseTree, Visibility,
};

use crate::cargo_meta::WorkspaceMeta;
use crate::uast::*;

const MAX_RAW_TOKENS: usize = 2048;

fn truncate_text(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        return s.to_string();
    }
    let mut out: String = s.chars().take(max).collect();
    out.push_str("...");
    out
}

fn syn_path_to_string(path: &syn::Path) -> String {
    let mut segments: Vec<String> = path.segments.iter().map(|s| s.ident.to_string()).collect();
    if let Some(first) = segments.first_mut() {
        if path.leading_colon.is_some() {
            *first = format!("::{}", first);
        }
    }
    segments.join("::")
}

fn vis_to_string(vis: &Visibility) -> String {
    match vis {
        Visibility::Public(_) => "pub".to_string(),
        Visibility::Restricted(r) => r.to_token_stream().to_string(),
        Visibility::Inherited => String::new(),
    }
}

fn raw_type_string(ty: &Type) -> String {
    truncate_text(&ty.to_token_stream().to_string(), 256)
}

#[derive(Clone, Debug)]
struct FileMeta {
    crate_name: String,
    crate_display_name: String,
    module_path: String,
    is_crate_root: bool,
    is_mod_rs: bool,
    is_orphan: bool,
    edition: String,
    target_kinds: Vec<String>,
    package_name: String,
    is_single: bool,
    edition_inferred: bool,
}

struct FileEntry {
    node: Value,
    package_name: String,
}

struct ProjectBuilder<'a> {
    root: PathBuf,
    workspace: &'a WorkspaceMeta,
    files: BTreeMap<String, FileEntry>,
    visited: HashSet<PathBuf>,
    diagnostics: Vec<Value>,
}

fn compile_unit_meta(meta: &FileMeta, parse_error: bool) -> Value {
    let mut m = Map::new();
    m.insert("crateName".into(), Value::String(meta.crate_name.clone()));
    m.insert(
        "crateDisplayName".into(),
        Value::String(meta.crate_display_name.clone()),
    );
    m.insert("modulePath".into(), Value::String(meta.module_path.clone()));
    m.insert(
        "moduleName".into(),
        Value::String(
            meta.module_path
                .rsplit("::")
                .next()
                .unwrap_or("")
                .to_string(),
        ),
    );
    m.insert("isCrateRoot".into(), Value::Bool(meta.is_crate_root));
    m.insert("isModRs".into(), Value::Bool(meta.is_mod_rs));
    m.insert("isOrphan".into(), Value::Bool(meta.is_orphan));
    m.insert("edition".into(), Value::String(meta.edition.clone()));
    m.insert(
        "targetKinds".into(),
        Value::Array(
            meta.target_kinds
                .iter()
                .cloned()
                .map(Value::String)
                .collect(),
        ),
    );
    m.insert(
        "packageName".into(),
        Value::String(meta.package_name.clone()),
    );
    m.insert("isSingle".into(), Value::Bool(meta.is_single));
    m.insert("editionInferred".into(), Value::Bool(meta.edition_inferred));
    m.insert("columnUnit".into(), Value::String(COLUMN_UNIT.to_string()));
    m.insert("rustSchemaVersion".into(), Value::String("1".to_string()));
    if parse_error {
        m.insert("parseError".into(), Value::Bool(true));
    }
    Value::Object(m)
}

fn build_compile_unit(meta: &FileMeta, path_str: &str, body: Vec<Value>, span: Span) -> Value {
    let pkg_meta = json!({
        "kind": if meta.is_crate_root { "crate" } else { "module" },
        "crateName": meta.crate_name,
        "modulePath": meta.module_path,
        "isCrateRoot": meta.is_crate_root
    });
    let pkg = package_declaration(
        identifier(&meta.module_path, span, path_str, empty_meta()),
        span,
        path_str,
        pkg_meta,
    );
    let mut full_body = vec![pkg];
    full_body.extend(body);
    make_node(
        "CompileUnit",
        span,
        path_str,
        json!({
            "body": full_body,
            "language": "rust",
            "languageVersion": meta.edition,
            "uri": meta.module_path,
            "version": UAST_VERSION
        }),
        compile_unit_meta(meta, false),
    )
}

pub fn parse_single_file(
    path: &Path,
    edition: &str,
    edition_inferred: bool,
) -> Result<Value, String> {
    let canon = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let path_str = canon.to_string_lossy().to_string();
    let raw_source = fs::read_to_string(&canon)
        .map_err(|e| format!("failed to read {}: {}", canon.display(), e))?;
    let source = raw_source
        .strip_prefix('\u{feff}')
        .unwrap_or(&raw_source)
        .to_string();
    let parsed = syn::parse_file(&source).map_err(|e| e.to_string())?;
    let meta = FileMeta {
        crate_name: "__single__".to_string(),
        crate_display_name: "__single__".to_string(),
        module_path: "crate".to_string(),
        is_crate_root: true,
        is_mod_rs: false,
        is_orphan: false,
        edition: edition.to_string(),
        target_kinds: Vec::new(),
        package_name: "crate".to_string(),
        is_single: true,
        edition_inferred,
    };
    let body = map_items(
        &parsed.items,
        &path_str,
        "crate",
        canon.parent().unwrap_or(Path::new("/")),
    );
    let span = Span::call_site();
    Ok(build_compile_unit(&meta, &path_str, body, span))
}

pub fn parse_project(root_dir: &Path, workspace: &WorkspaceMeta) -> Value {
    let root = fs::canonicalize(root_dir).unwrap_or_else(|_| root_dir.to_path_buf());
    let mut builder = ProjectBuilder {
        root: root.clone(),
        workspace,
        files: BTreeMap::new(),
        visited: HashSet::new(),
        diagnostics: Vec::new(),
    };
    if let Some(reason) = &workspace.fallback_reason {
        builder.diagnostics.push(json!({
            "level": "warning",
            "file": root.to_string_lossy(),
            "message": format!("metadata fallback to directory scan: {}", reason)
        }));
    }

    let mut crates: Vec<_> = workspace.crates.iter().collect();
    crates.sort_by(|a, b| a.package_name.cmp(&b.package_name));
    for krate in crates {
        let mut targets = krate.targets.clone();
        targets.sort_by(|a, b| a.src_path.cmp(&b.src_path));
        for target in targets {
            if !target.src_path.is_file() {
                continue;
            }
            let edition = target
                .edition
                .clone()
                .unwrap_or_else(|| krate.edition.clone());
            let module_path = krate.crate_name.clone();
            let meta = FileMeta {
                crate_name: krate.crate_name.clone(),
                crate_display_name: krate.package_name.clone(),
                module_path: module_path.clone(),
                is_crate_root: true,
                is_mod_rs: false,
                is_orphan: false,
                edition,
                target_kinds: target.kinds.clone(),
                package_name: module_path,
                is_single: false,
                edition_inferred: false,
            };
            let context_dir = target
                .src_path
                .parent()
                .map(Path::to_path_buf)
                .unwrap_or_else(|| root.clone());
            builder.build_file(
                &target.src_path,
                meta,
                &context_dir,
                &krate.crate_name,
                &krate.package_name,
                &krate.edition,
                &target.kinds,
            );
        }
    }

    for path in collect_rs_files(&root) {
        let canon = fs::canonicalize(&path).unwrap_or(path);
        if builder.visited.contains(&canon) {
            continue;
        }
        let meta = builder.orphan_meta(&canon);
        let context_dir = module_context_dir(&canon, meta.is_crate_root);
        let crate_name = meta.crate_name.clone();
        let display = meta.crate_display_name.clone();
        let edition = meta.edition.clone();
        let kinds = meta.target_kinds.clone();
        builder.build_file(
            &canon,
            meta,
            &context_dir,
            &crate_name,
            &display,
            &edition,
            &kinds,
        );
    }

    builder.finish()
}

impl<'a> ProjectBuilder<'a> {
    fn orphan_meta(&self, path: &Path) -> FileMeta {
        let mut best: Option<&crate::cargo_meta::CrateMeta> = None;
        for krate in &self.workspace.crates {
            let crate_dir = krate
                .manifest_path
                .as_deref()
                .and_then(Path::parent)
                .map(Path::to_path_buf)
                .unwrap_or_else(|| self.root.clone());
            if path.starts_with(&crate_dir) {
                let better = best
                    .map(|b| {
                        let bdir = b
                            .manifest_path
                            .as_deref()
                            .and_then(Path::parent)
                            .map(Path::to_path_buf)
                            .unwrap_or_else(|| self.root.clone());
                        crate_dir.as_os_str().len() > bdir.as_os_str().len()
                    })
                    .unwrap_or(true);
                if better {
                    best = Some(krate);
                }
            }
        }
        if let Some(krate) = best {
            let crate_dir = krate
                .manifest_path
                .as_deref()
                .and_then(Path::parent)
                .map(Path::to_path_buf)
                .unwrap_or_else(|| self.root.clone());
            let rel = path
                .strip_prefix(&crate_dir)
                .unwrap_or(path)
                .to_string_lossy()
                .replace('\\', "/");
            let stem = rel.trim_end_matches(".rs");
            let mod_part = stem.strip_prefix("src/").unwrap_or(stem).replace('/', "::");
            let module_path = if mod_part == "main" || mod_part == "lib" {
                krate.crate_name.clone()
            } else {
                format!("{}::{}", krate.crate_name, mod_part)
            };
            let is_root = (mod_part == "main" || mod_part == "lib") && rel.starts_with("src/");
            return FileMeta {
                crate_name: krate.crate_name.clone(),
                crate_display_name: krate.package_name.clone(),
                module_path: module_path.clone(),
                is_crate_root: is_root,
                is_mod_rs: path.file_name().and_then(|n| n.to_str()) == Some("mod.rs"),
                is_orphan: true,
                edition: krate.edition.clone(),
                target_kinds: Vec::new(),
                package_name: module_path,
                is_single: false,
                edition_inferred: false,
            };
        }
        let rel = path
            .strip_prefix(&self.root)
            .unwrap_or(path)
            .to_string_lossy()
            .replace('\\', "/");
        let stem = rel.trim_end_matches(".rs");
        let module_path = if stem == "lib" || stem == "main" {
            "__unknown_crate__".to_string()
        } else {
            format!(
                "__unknown_crate__::{}",
                stem.trim_start_matches("src/").replace('/', "::")
            )
        };
        FileMeta {
            crate_name: "__unknown_crate__".to_string(),
            crate_display_name: "__unknown_crate__".to_string(),
            module_path: module_path.clone(),
            is_crate_root: stem == "lib" || stem == "main",
            is_mod_rs: path.file_name().and_then(|n| n.to_str()) == Some("mod.rs"),
            is_orphan: true,
            edition: "2021".to_string(),
            target_kinds: Vec::new(),
            package_name: module_path,
            is_single: false,
            edition_inferred: true,
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn build_file(
        &mut self,
        path: &Path,
        meta: FileMeta,
        context_dir: &Path,
        crate_name: &str,
        crate_display: &str,
        crate_edition: &str,
        target_kinds: &[String],
    ) {
        let canon = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
        if self.visited.contains(&canon) {
            return;
        }
        self.visited.insert(canon.clone());
        let path_str = canon.to_string_lossy().to_string();
        let source = match fs::read_to_string(&canon) {
            Ok(s) => s.strip_prefix('\u{feff}').unwrap_or(&s).to_string(),
            Err(e) => {
                self.diagnostics.push(json!({
                    "level": "error",
                    "file": path_str,
                    "message": format!("failed to read file: {}", e)
                }));
                return;
            }
        };
        let span = Span::call_site();
        let parsed = match syn::parse_file(&source) {
            Ok(file) => file,
            Err(err) => {
                self.diagnostics.push(json!({
                    "level": "error",
                    "file": path_str,
                    "message": err.to_string()
                }));
                let mut meta_err = meta.clone();
                meta_err.module_path = meta.module_path.clone();
                let unit = build_compile_unit(&meta_err, &path_str, Vec::new(), span);
                // Mark parseError on CompileUnit meta while keeping PackageDeclaration.
                let mut unit = unit;
                if let Some(obj) = unit.as_object_mut() {
                    if let Some(meta_obj) = obj.get_mut("_meta").and_then(Value::as_object_mut) {
                        meta_obj.insert("parseError".into(), Value::Bool(true));
                    }
                }
                self.files.insert(
                    path_str,
                    FileEntry {
                        node: unit,
                        package_name: meta.package_name.clone(),
                    },
                );
                return;
            }
        };

        // Discover external `mod foo;` files recursively (foo.rs / foo/mod.rs).
        self.discover_external_mods(
            &parsed.items,
            &meta.module_path,
            context_dir,
            crate_name,
            crate_display,
            crate_edition,
            target_kinds,
        );

        let body = map_items(&parsed.items, &path_str, &meta.module_path, context_dir);
        let unit = build_compile_unit(&meta, &path_str, body, span);
        self.files.insert(
            path_str,
            FileEntry {
                node: unit,
                package_name: meta.package_name.clone(),
            },
        );
    }

    #[allow(clippy::too_many_arguments)]
    fn discover_external_mods(
        &mut self,
        items: &[Item],
        parent_module_path: &str,
        context_dir: &Path,
        crate_name: &str,
        crate_display: &str,
        crate_edition: &str,
        target_kinds: &[String],
    ) {
        for item in items {
            if let Item::Mod(item_mod) = item {
                let name = item_mod.ident.to_string();
                let child_module_path = format!("{}::{}", parent_module_path, name);
                if let Some((_, content)) = &item_mod.content {
                    // Inline module: discover nested external mods relative to current context.
                    self.discover_external_mods(
                        content,
                        &child_module_path,
                        context_dir,
                        crate_name,
                        crate_display,
                        crate_edition,
                        target_kinds,
                    );
                    continue;
                }
                let Some(resolved) = resolve_mod_file(context_dir, &name) else {
                    continue;
                };
                let child_context = module_context_dir(&resolved, false);
                let child_meta = FileMeta {
                    crate_name: crate_name.to_string(),
                    crate_display_name: crate_display.to_string(),
                    module_path: child_module_path.clone(),
                    is_crate_root: false,
                    is_mod_rs: resolved.file_name().and_then(|n| n.to_str()) == Some("mod.rs"),
                    is_orphan: false,
                    edition: crate_edition.to_string(),
                    target_kinds: target_kinds.to_vec(),
                    package_name: child_module_path,
                    is_single: false,
                    edition_inferred: false,
                };
                self.build_file(
                    &resolved,
                    child_meta,
                    &child_context,
                    crate_name,
                    crate_display,
                    crate_edition,
                    target_kinds,
                );
            }
        }
    }

    fn finish(self) -> Value {
        let mut files = Map::new();
        for (path, entry) in self.files {
            files.insert(
                path,
                json!({
                    "node": entry.node,
                    "packageName": entry.package_name
                }),
            );
        }
        let package_info = json!({
            "pathName": "",
            "files": Value::Object(files),
            "subs": Value::Object(Map::new())
        });

        let mut crates = Map::new();
        let mut crate_names: Vec<&str> = self
            .workspace
            .crates
            .iter()
            .map(|c| c.package_name.as_str())
            .collect();
        crate_names.sort();
        for name in crate_names {
            if let Some(krate) = self
                .workspace
                .crates
                .iter()
                .find(|c| c.package_name == name)
            {
                let mut targets = Vec::new();
                for target in &krate.targets {
                    targets.push(json!({
                        "kind": target.kinds,
                        "name": target.name,
                        "srcPath": target.src_path.to_string_lossy(),
                        "isCrateRoot": true
                    }));
                }
                let src_dir = krate
                    .manifest_path
                    .as_deref()
                    .and_then(Path::parent)
                    .map(|p| p.join("src"))
                    .unwrap_or_else(|| self.root.join("src"));
                crates.insert(
                    name.to_string(),
                    json!({
                        "name": krate.package_name,
                        "crateName": krate.crate_name,
                        "version": krate.version,
                        "edition": krate.edition,
                        "manifestPath": krate.manifest_path.as_ref().map(|p| p.to_string_lossy().to_string()),
                        "srcDir": src_dir.to_string_lossy(),
                        "targets": targets,
                        "deps": []
                    }),
                );
            }
        }

        let module_name = if self.workspace.crates.len() == 1 {
            self.workspace.crates[0].package_name.clone()
        } else {
            self.root
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("__unknown_module__")
                .to_string()
        };

        json!({
            "language": "rust",
            "uastVersion": UAST_VERSION,
            "moduleName": module_name,
            "workspace": {
                "root": self.workspace.root.to_string_lossy(),
                "members": self.workspace.members,
                "defaultMembers": self.workspace.default_members,
                "metadataSource": self.workspace.metadata_source
            },
            "crates": Value::Object(crates),
            "packageInfo": package_info,
            "diagnostics": self.diagnostics
        })
    }
}

fn collect_rs_files(root: &Path) -> Vec<PathBuf> {
    fn walk(dir: &Path, out: &mut Vec<PathBuf>) {
        let Ok(entries) = fs::read_dir(dir) else {
            return;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with('.')
                || name == "target"
                || name == "node_modules"
                || name == "vendor"
            {
                continue;
            }
            let Ok(meta) = fs::symlink_metadata(&path) else {
                continue;
            };
            if meta.file_type().is_symlink() {
                continue;
            }
            if meta.is_dir() {
                walk(&path, out);
            } else if path.extension().and_then(|e| e.to_str()) == Some("rs") {
                out.push(path);
            }
        }
    }
    let mut out = Vec::new();
    walk(root, &mut out);
    out.sort();
    out
}

fn resolve_mod_file(context_dir: &Path, name: &str) -> Option<PathBuf> {
    let direct = context_dir.join(format!("{}.rs", name));
    if direct.is_file() {
        return Some(fs::canonicalize(&direct).unwrap_or(direct));
    }
    let nested = context_dir.join(name).join("mod.rs");
    if nested.is_file() {
        return Some(fs::canonicalize(&nested).unwrap_or(nested));
    }
    None
}

fn module_context_dir(file: &Path, is_crate_root: bool) -> PathBuf {
    let parent = file.parent().map(Path::to_path_buf).unwrap_or_default();
    let file_name = file.file_name().and_then(|n| n.to_str()).unwrap_or("");
    if is_crate_root || file_name == "mod.rs" || file_name == "lib.rs" || file_name == "main.rs" {
        parent
    } else {
        let stem = file.file_stem().and_then(|n| n.to_str()).unwrap_or("");
        parent.join(stem)
    }
}

fn map_items(items: &[Item], file: &str, module_path: &str, context_dir: &Path) -> Vec<Value> {
    let mut out = Vec::new();
    for item in items {
        out.extend(map_item(item, file, module_path, context_dir));
    }
    out
}

fn map_item(item: &Item, file: &str, module_path: &str, context_dir: &Path) -> Vec<Value> {
    match item {
        Item::Fn(f) => vec![map_fn(f, file)],
        Item::Use(u) => map_use(u, file, module_path),
        Item::Mod(m) => vec![map_mod(m, file, module_path, context_dir)],
        other => vec![noop(
            other.span(),
            file,
            json!({ "unsupported": true, "rustKind": "item" }),
        )],
    }
}

fn attr_info(attrs: &[Attribute]) -> (Vec<Value>, bool) {
    let mut out = Vec::new();
    let mut is_test = false;
    for attr in attrs {
        let path = syn_path_to_string(attr.path());
        let tokens = match &attr.meta {
            Meta::List(list) => Some(list.tokens.to_string()),
            Meta::NameValue(nv) => Some(nv.value.to_token_stream().to_string()),
            Meta::Path(_) => None,
        };
        if path == "test" || (path == "cfg" && tokens.as_deref().unwrap_or("").contains("test")) {
            is_test = true;
        }
        out.push(json!({
            "path": path,
            "tokens": tokens,
            "raw": truncate_text(&attr.to_token_stream().to_string(), MAX_RAW_TOKENS),
            "isInner": matches!(attr.style, syn::AttrStyle::Inner(_))
        }));
    }
    (out, is_test)
}

fn map_fn(f: &ItemFn, file: &str) -> Value {
    let span = f.span();
    let attrs = attr_info(&f.attrs);
    let visibility = vis_to_string(&f.vis);
    let mut modifiers = Vec::new();
    if !visibility.is_empty() {
        modifiers.push("pub".to_string());
    }
    if f.sig.asyncness.is_some() {
        modifiers.push("async".to_string());
    }
    if f.sig.unsafety.is_some() {
        modifiers.push("unsafe".to_string());
    }
    if f.sig.constness.is_some() {
        modifiers.push("const".to_string());
    }
    if f.sig.abi.is_some() {
        modifiers.push("extern".to_string());
    }

    let mut parameters = Vec::new();
    for (idx, arg) in f.sig.inputs.iter().enumerate() {
        match arg {
            FnArg::Receiver(_) => continue,
            FnArg::Typed(pt) => {
                let (pat, pattern_meta) = match &*pt.pat {
                    Pat::Ident(pi) => (
                        pi.ident.to_string(),
                        if pi.mutability.is_some() {
                            json!({ "mutability": "mut" })
                        } else {
                            json!({})
                        },
                    ),
                    Pat::Wild(_) => ("_".to_string(), json!({ "pattern": "_" })),
                    other => {
                        let raw =
                            truncate_text(&other.to_token_stream().to_string(), MAX_RAW_TOKENS);
                        (
                            format!("__arg{}", idx),
                            json!({ "pattern": raw, "unsupportedPattern": true }),
                        )
                    }
                };
                let pat_span = pt.pat.span();
                let var_type = map_type(&pt.ty, file);
                let mut meta = Map::new();
                meta.insert("parameterKind".into(), Value::String("positional".into()));
                meta.insert(
                    "pattern".into(),
                    Value::String(truncate_text(
                        &pt.pat.to_token_stream().to_string(),
                        MAX_RAW_TOKENS,
                    )),
                );
                if let Some(obj) = pattern_meta.as_object() {
                    for (k, v) in obj {
                        meta.insert(k.clone(), v.clone());
                    }
                }
                let id = identifier(&pat, pat_span, file, empty_meta());
                parameters.push(var_decl(
                    id,
                    Value::Null,
                    var_type,
                    true,
                    pt.span(),
                    file,
                    Value::Object(meta),
                ));
            }
        }
    }

    let return_type = match &f.sig.output {
        ReturnType::Default => void_type(f.sig.ident.span(), file, empty_meta()),
        ReturnType::Type(_, ty) => map_type(ty, file),
    };
    let body = map_block(&f.block, true, file);
    let mut meta = Map::new();
    meta.insert("visibility".into(), Value::String(visibility));
    meta.insert("isAsync".into(), Value::Bool(f.sig.asyncness.is_some()));
    meta.insert("isUnsafe".into(), Value::Bool(f.sig.unsafety.is_some()));
    meta.insert("isConst".into(), Value::Bool(f.sig.constness.is_some()));
    if f.sig.abi.is_some() {
        meta.insert("isExtern".into(), Value::Bool(true));
    }
    if attrs.1 {
        meta.insert("isTest".into(), Value::Bool(true));
    }
    if !attrs.0.is_empty() {
        meta.insert("attributes".into(), Value::Array(attrs.0));
    }
    function_def(
        identifier(
            &f.sig.ident.to_string(),
            f.sig.ident.span(),
            file,
            empty_meta(),
        ),
        parameters,
        return_type,
        body,
        modifiers,
        span,
        file,
        Value::Object(meta),
    )
}

fn map_block(block: &Block, as_fn_body: bool, file: &str) -> Value {
    let mut body = Vec::new();
    let stmts = &block.stmts;
    for (idx, stmt) in stmts.iter().enumerate() {
        let is_last = idx + 1 == stmts.len();
        match stmt {
            Stmt::Local(local) => body.extend(map_local(local, file)),
            Stmt::Item(item) => {
                body.extend(map_item(item, file, "crate", Path::new(".")));
            }
            Stmt::Macro(stmt_macro) => {
                let mapped = map_macro(&stmt_macro.mac, stmt_macro.span(), file);
                body.push(expression_stmt(
                    mapped,
                    stmt_macro.span(),
                    file,
                    empty_meta(),
                ));
            }
            Stmt::Expr(expr, semi) => {
                let mapped = map_expr(expr, file);
                let ty = mapped.get("type").and_then(Value::as_str).unwrap_or("");
                if is_last && as_fn_body && semi.is_none() {
                    if ty == "ReturnStatement" || ty == "ThrowStatement" {
                        body.push(mapped);
                    } else {
                        body.push(return_stmt(mapped, expr.span(), file, empty_meta()));
                    }
                } else if ty == "ReturnStatement" || ty == "ThrowStatement" {
                    body.push(mapped);
                } else {
                    body.push(expression_stmt(mapped, expr.span(), file, empty_meta()));
                }
            }
        }
    }
    scoped_stmt(
        body,
        Value::Null,
        block.span(),
        file,
        json!({ "block": true }),
    )
}

fn map_local(local: &syn::Local, file: &str) -> Vec<Value> {
    let span = local.span();
    let attrs = attr_info(&local.attrs);
    let (pat, type_hint) = match &local.pat {
        Pat::Type(pt) => (&*pt.pat, Some(map_type(&pt.ty, file))),
        other => (other, None),
    };
    let pattern_raw = truncate_text(&local.pat.to_token_stream().to_string(), MAX_RAW_TOKENS);
    match (&local.init, pat) {
        (None, Pat::Ident(ip)) => {
            let mut meta = attrs_map(&attrs.0);
            meta.insert("isLet".into(), Value::Bool(true));
            meta.insert(
                "mutability".into(),
                Value::String(if ip.mutability.is_some() { "mut" } else { "" }.to_string()),
            );
            meta.insert("pattern".into(), Value::String(pattern_raw));
            vec![var_decl(
                identifier(&ip.ident.to_string(), ip.ident.span(), file, empty_meta()),
                Value::Null,
                type_hint.unwrap_or_else(|| dynamic_type(span, file, empty_meta())),
                false,
                span,
                file,
                Value::Object(meta),
            )]
        }
        (Some(init), Pat::Ident(ip)) => {
            let expr_val = map_expr(&init.expr, file);
            let mut meta = attrs_map(&attrs.0);
            meta.insert("isLet".into(), Value::Bool(true));
            meta.insert(
                "mutability".into(),
                Value::String(if ip.mutability.is_some() { "mut" } else { "" }.to_string()),
            );
            meta.insert("pattern".into(), Value::String(pattern_raw));
            if ip.by_ref.is_some() {
                meta.insert("byRef".into(), Value::Bool(true));
            }
            vec![var_decl(
                identifier(&ip.ident.to_string(), ip.ident.span(), file, empty_meta()),
                expr_val,
                type_hint.unwrap_or_else(|| dynamic_type(span, file, empty_meta())),
                false,
                span,
                file,
                Value::Object(meta),
            )]
        }
        (Some(init), Pat::Wild(_)) => {
            let expr_val = map_expr(&init.expr, file);
            let mut meta = attrs_map(&attrs.0);
            meta.insert("isLetWild".into(), Value::Bool(true));
            vec![expression_stmt(expr_val, span, file, Value::Object(meta))]
        }
        _ => vec![noop(
            span,
            file,
            json!({
                "unsupported": true,
                "rustKind": "let_pattern",
                "pattern": pattern_raw
            }),
        )],
    }
}

fn attrs_map(attrs: &[Value]) -> Map<String, Value> {
    let mut m = Map::new();
    if !attrs.is_empty() {
        m.insert("attributes".into(), Value::Array(attrs.to_vec()));
    }
    m
}

fn flatten_use_tree(
    tree: &UseTree,
    prefix: &mut Vec<String>,
    out: &mut Vec<(Vec<String>, String, String, bool)>,
) {
    match tree {
        UseTree::Path(p) => {
            prefix.push(p.ident.to_string());
            flatten_use_tree(&p.tree, prefix, out);
            prefix.pop();
        }
        UseTree::Name(n) => {
            let mut segs = prefix.clone();
            let name = n.ident.to_string();
            segs.push(name.clone());
            out.push((segs, name.clone(), name, false));
        }
        UseTree::Rename(r) => {
            let mut segs = prefix.clone();
            let imported = r.ident.to_string();
            segs.push(imported.clone());
            out.push((segs, r.rename.to_string(), imported, false));
        }
        UseTree::Glob(_) => {
            out.push((prefix.clone(), "*".to_string(), "*".to_string(), true));
        }
        UseTree::Group(g) => {
            for item in &g.items {
                flatten_use_tree(item, prefix, out);
            }
        }
    }
}

fn map_use(item_use: &ItemUse, file: &str, module_path: &str) -> Vec<Value> {
    let span = item_use.span();
    let visibility = vis_to_string(&item_use.vis);
    let mut leaves = Vec::new();
    flatten_use_tree(&item_use.tree, &mut Vec::new(), &mut leaves);
    let mut out = Vec::new();
    for (segments, local, imported, glob) in leaves {
        let full = if glob {
            format!("{}::*", segments.join("::"))
        } else {
            segments.join("::")
        };
        let (from_path, imported_name) = if glob {
            (segments.join("::"), "*".to_string())
        } else if segments.len() > 1 {
            (
                segments[..segments.len() - 1].join("::"),
                segments.last().cloned().unwrap_or_default(),
            )
        } else {
            (
                String::new(),
                segments.first().cloned().unwrap_or(imported.clone()),
            )
        };
        let _ = module_path;
        let from_lit = string_literal(&from_path, span, file, empty_meta());
        let local_id = identifier(&local, span, file, empty_meta());
        let imported_id = identifier(&imported_name, span, file, empty_meta());
        let init = import_expr(
            from_lit,
            local_id.clone(),
            imported_id,
            span,
            file,
            empty_meta(),
        );
        let mut meta = Map::new();
        meta.insert("isUse".into(), Value::Bool(true));
        meta.insert("usePath".into(), Value::String(full));
        meta.insert(
            "pathSegments".into(),
            Value::Array(segments.iter().cloned().map(Value::String).collect()),
        );
        meta.insert("visibility".into(), Value::String(visibility.clone()));
        if glob {
            meta.insert("glob".into(), Value::Bool(true));
        }
        if local != imported && !glob {
            meta.insert("rename".into(), Value::Bool(true));
        }
        out.push(var_decl(
            local_id,
            init,
            dynamic_type(span, file, empty_meta()),
            false,
            span,
            file,
            Value::Object(meta),
        ));
    }
    out
}

fn map_mod(item_mod: &ItemMod, file: &str, module_path: &str, context_dir: &Path) -> Value {
    let span = item_mod.span();
    let name = item_mod.ident.to_string();
    let child_module_path = format!("{}::{}", module_path, name);
    let mut meta = Map::new();
    meta.insert("isModule".into(), Value::Bool(true));
    meta.insert("external".into(), Value::Bool(item_mod.content.is_none()));
    meta.insert(
        "modulePath".into(),
        Value::String(child_module_path.clone()),
    );
    let visibility = vis_to_string(&item_mod.vis);
    if !visibility.is_empty() {
        meta.insert("visibility".into(), Value::String(visibility));
    }
    let body = match &item_mod.content {
        Some((_, items)) => map_items(items, file, &child_module_path, context_dir),
        None => {
            if let Some(resolved) = resolve_mod_file(context_dir, &name) {
                meta.insert(
                    "resolvedFile".into(),
                    Value::String(resolved.to_string_lossy().to_string()),
                );
            }
            Vec::new()
        }
    };
    scoped_stmt(
        body,
        identifier(&name, item_mod.ident.span(), file, empty_meta()),
        span,
        file,
        Value::Object(meta),
    )
}

fn map_type(ty: &Type, file: &str) -> Value {
    let span = ty.span();
    let type_meta = json!({
        "rustType": raw_type_string(ty)
    });
    match ty {
        Type::Path(tp) => {
            let path_str = syn_path_to_string(&tp.path);
            let last = tp.path.segments.last();
            let name = last
                .map(|s| s.ident.to_string())
                .unwrap_or_else(|| "Unknown".to_string());
            let mut type_args = Vec::new();
            if let Some(seg) = last {
                if let PathArguments::AngleBracketed(args) = &seg.arguments {
                    for arg in &args.args {
                        if let GenericArgument::Type(t) = arg {
                            type_args.push(map_type(t, file));
                        }
                    }
                }
            }
            match name.as_str() {
                "bool" => prim_with_meta("boolean", &name, span, file, &type_meta),
                "i8" | "i16" | "i32" | "i64" | "i128" | "isize" | "u8" | "u16" | "u32" | "u64"
                | "u128" | "usize" | "f32" | "f64" => {
                    prim_with_meta("number", &name, span, file, &type_meta)
                }
                "char" | "str" => prim_with_meta("string", &name, span, file, &type_meta),
                "string" | "String" => {
                    let mut m = type_meta.clone();
                    if let Some(obj) = m.as_object_mut() {
                        obj.insert("rustPath".into(), Value::String(path_str));
                    }
                    scoped_type(&name, None, type_args, span, file, m)
                }
                "Vec" => {
                    let element = type_args
                        .first()
                        .cloned()
                        .unwrap_or_else(|| dynamic_type(span, file, empty_meta()));
                    array_type(element, None, span, file, type_meta)
                }
                "HashMap" | "BTreeMap" | "IndexMap" if type_args.len() >= 2 => map_type_node(
                    type_args[0].clone(),
                    type_args[1].clone(),
                    span,
                    file,
                    type_meta,
                ),
                "HashMap" | "BTreeMap" | "IndexMap" => {
                    let mut m = type_meta.clone();
                    if let Some(obj) = m.as_object_mut() {
                        obj.insert("rustPath".into(), Value::String(path_str));
                    }
                    scoped_type(&name, None, type_args, span, file, m)
                }
                _ => {
                    let mut m = type_meta.clone();
                    if let Some(obj) = m.as_object_mut() {
                        obj.insert("rustPath".into(), Value::String(path_str));
                    }
                    scoped_type(&name, None, type_args, span, file, m)
                }
            }
        }
        Type::Reference(tr) => {
            let element = map_type(&tr.elem, file);
            let mut meta = type_meta;
            if tr.mutability.is_some() {
                meta["mutability"] = Value::String("mut".into());
            }
            if let Some(life) = &tr.lifetime {
                meta["lifetime"] = Value::String(life.ident.to_string());
            }
            pointer_type("reference", element, span, file, meta)
        }
        Type::Ptr(tp) => {
            let element = map_type(&tp.elem, file);
            let mut meta = type_meta;
            meta["mutability"] = Value::String(
                if tp.mutability.is_some() {
                    "mut"
                } else {
                    "const"
                }
                .to_string(),
            );
            pointer_type("pointer", element, span, file, meta)
        }
        Type::Tuple(tp) => {
            if tp.elems.is_empty() {
                void_type(span, file, type_meta)
            } else {
                let elements = tp.elems.iter().map(|t| map_type(t, file)).collect();
                tuple_type(elements, span, file, type_meta)
            }
        }
        Type::Array(arr) => {
            let element = map_type(&arr.elem, file);
            let len = map_expr(&arr.len, file);
            array_type(element, Some(len), span, file, type_meta)
        }
        Type::Slice(sl) => {
            let element = map_type(&sl.elem, file);
            let mut meta = type_meta;
            meta["isSlice"] = Value::Bool(true);
            array_type(element, None, span, file, meta)
        }
        Type::Paren(p) => map_type(&p.elem, file),
        Type::Group(g) => map_type(&g.elem, file),
        Type::Never(_) => void_type(span, file, type_meta),
        Type::Infer(_) => dynamic_type(span, file, type_meta),
        Type::ImplTrait(_) | Type::TraitObject(_) | Type::BareFn(_) | Type::Macro(_) => {
            dynamic_type(span, file, type_meta)
        }
        other => {
            let mut meta = type_meta;
            meta["rustType"] = Value::String(raw_type_string(other));
            dynamic_type(span, file, meta)
        }
    }
}

fn prim_with_meta(kind: &str, name: &str, span: Span, file: &str, meta: &Value) -> Value {
    primitive_type(kind, name, span, file, meta.clone())
}

fn map_expr(expr: &Expr, file: &str) -> Value {
    let span = expr.span();
    match expr {
        Expr::Lit(lit) => map_lit(&lit.lit, span, file),
        Expr::Path(path_expr) => path_to_expr(&path_expr.path, span, file).unwrap_or_else(|| {
            noop(
                span,
                file,
                json!({ "unsupported": true, "rustKind": "empty_path" }),
            )
        }),
        Expr::Call(call) => map_call(call, file),
        Expr::MethodCall(method) => map_method_call(method, file),
        Expr::Field(field) => {
            let object = map_expr(&field.base, file);
            let (property, meta) = match &field.member {
                Member::Named(ident) => (
                    identifier(&ident.to_string(), ident.span(), file, empty_meta()),
                    json!({ "field": ident.to_string() }),
                ),
                Member::Unnamed(index) => (
                    number_literal(index.index as i64, index.span(), file, empty_meta()),
                    json!({
                        "field": index.index.to_string(),
                        "tupleIndex": true
                    }),
                ),
            };
            member_access(object, property, false, span, file, meta)
        }
        Expr::Macro(expr_macro) => map_macro(&expr_macro.mac, span, file),
        Expr::Return(ret) => {
            let arg = ret
                .expr
                .as_ref()
                .map(|e| map_expr(e, file))
                .unwrap_or_else(|| noop(span, file, empty_meta()));
            return_stmt(arg, span, file, empty_meta())
        }
        Expr::Reference(reference) => reference_expr(
            map_expr(&reference.expr, file),
            span,
            file,
            json!({
                "mutability": if reference.mutability.is_some() { "mut" } else { "" }
            }),
        ),
        Expr::Paren(p) => map_expr(&p.expr, file),
        Expr::Group(g) => map_expr(&g.expr, file),
        Expr::Binary(binary_expr) => {
            let op = binop_to_str(&binary_expr.op);
            let left = map_expr(&binary_expr.left, file);
            let right = map_expr(&binary_expr.right, file);
            if is_assign_op(op) {
                assignment(left, right, op, span, file, empty_meta())
            } else {
                binary(op, left, right, span, file, empty_meta())
            }
        }
        Expr::Unary(unary_expr) => {
            let op = match &unary_expr.op {
                UnOp::Not(_) => "!",
                UnOp::Neg(_) => "-",
                UnOp::Deref(_) => "*",
                _ => "?",
            };
            if op == "*" {
                return noop(
                    span,
                    file,
                    json!({ "unsupported": true, "rustKind": "deref_expr" }),
                );
            }
            unary(
                op,
                map_expr(&unary_expr.expr, file),
                false,
                span,
                file,
                empty_meta(),
            )
        }
        Expr::Assign(assign) => assignment(
            map_expr(&assign.left, file),
            map_expr(&assign.right, file),
            "=",
            span,
            file,
            empty_meta(),
        ),
        Expr::Block(_)
        | Expr::Closure(_)
        | Expr::If(_)
        | Expr::Match(_)
        | Expr::Loop(_)
        | Expr::While(_)
        | Expr::ForLoop(_)
        | Expr::Async(_)
        | Expr::Await(_)
        | Expr::Try(_)
        | Expr::Struct(_)
        | Expr::Array(_)
        | Expr::Tuple(_)
        | Expr::Index(_)
        | Expr::Range(_)
        | Expr::Cast(_)
        | Expr::Unsafe(_)
        | Expr::Break(_)
        | Expr::Continue(_)
        | Expr::RawAddr(_) => noop(
            span,
            file,
            json!({ "unsupported": true, "rustKind": "expr" }),
        ),
        _ => noop(
            span,
            file,
            json!({ "unsupported": true, "rustKind": "expr" }),
        ),
    }
}

fn map_call(call: &ExprCall, file: &str) -> Value {
    let span = call.span();
    let callee = map_expr(&call.func, file);
    let arguments = call.args.iter().map(|a| map_expr(a, file)).collect();
    let mut meta = Map::new();
    if let Some(rust_path) = expr_path_string(&call.func) {
        meta.insert("rustPath".into(), Value::String(rust_path.clone()));
        if rust_path.contains("::") {
            meta.insert("isPathCall".into(), Value::Bool(true));
        }
    }
    call_expr(callee, arguments, span, file, Value::Object(meta))
}

fn map_method_call(call: &ExprMethodCall, file: &str) -> Value {
    let span = call.span();
    let object = map_expr(&call.receiver, file);
    let method_name = call.method.to_string();
    let property = identifier(&method_name, call.method.span(), file, empty_meta());
    let callee = member_access(object, property, false, span, file, empty_meta());
    let arguments = call.args.iter().map(|a| map_expr(a, file)).collect();
    let meta = json!({
        "isMethodCall": true,
        "rustMethod": method_name
    });
    call_expr(callee, arguments, span, file, meta)
}

fn expr_path_string(expr: &Expr) -> Option<String> {
    match expr {
        Expr::Path(path) => Some(syn_path_to_string(&path.path)),
        _ => None,
    }
}

fn path_to_expr(path: &syn::Path, span: Span, file: &str) -> Option<Value> {
    let segments: Vec<&syn::PathSegment> = path.segments.iter().collect();
    if segments.is_empty() {
        return None;
    }
    let full_path = syn_path_to_string(path);
    let seg_names: Vec<String> = segments.iter().map(|s| s.ident.to_string()).collect();
    let mut current = {
        let seg = segments[0];
        identifier(
            &seg.ident.to_string(),
            seg.ident.span(),
            file,
            json!({ "rustPath": seg_names[0] }),
        )
    };
    let mut acc = seg_names[0].clone();
    for seg in segments.iter().skip(1) {
        let name = seg.ident.to_string();
        acc = format!("{}::{}", acc, name);
        let property = identifier(&name, seg.ident.span(), file, empty_meta());
        current = member_access(
            current,
            property,
            false,
            span,
            file,
            json!({
                "rustPath": acc,
                "pathSegments": seg_names
            }),
        );
    }
    if segments.len() == 1 {
        if let Some(obj) = current.as_object_mut() {
            if let Some(meta_obj) = obj.get_mut("_meta").and_then(Value::as_object_mut) {
                meta_obj.insert("rustPath".into(), Value::String(full_path));
            }
        }
    } else if let Some(obj) = current.as_object_mut() {
        if let Some(meta_obj) = obj.get_mut("_meta").and_then(Value::as_object_mut) {
            meta_obj.insert("rustPath".into(), Value::String(full_path));
        }
    }
    Some(current)
}

fn map_lit(lit: &Lit, span: Span, file: &str) -> Value {
    match lit {
        Lit::Str(s) => string_literal(&s.value(), span, file, empty_meta()),
        Lit::Char(c) => string_literal(&c.value().to_string(), span, file, empty_meta()),
        Lit::Bool(b) => bool_literal(b.value, span, file, empty_meta()),
        Lit::Int(i) => match i.base10_parse::<i64>() {
            Ok(v) => number_literal(v, span, file, empty_meta()),
            Err(_) => string_literal(i.base10_digits(), span, file, empty_meta()),
        },
        Lit::Float(f) => match f.base10_parse::<f64>() {
            Ok(v) => literal(json!(v), "number", span, file, empty_meta()),
            Err(_) => string_literal(f.base10_digits(), span, file, empty_meta()),
        },
        Lit::Byte(b) => number_literal(b.value() as i64, span, file, empty_meta()),
        Lit::ByteStr(s) => string_literal(
            String::from_utf8_lossy(&s.value()).as_ref(),
            span,
            file,
            empty_meta(),
        ),
        _ => string_literal(
            &truncate_text(&lit.to_token_stream().to_string(), MAX_RAW_TOKENS),
            span,
            file,
            empty_meta(),
        ),
    }
}

fn split_top_level_tokens(tokens: &TokenStream) -> Vec<TokenStream> {
    let mut parts = Vec::new();
    let mut current = TokenStream::new();
    for tree in tokens.clone() {
        let is_comma = matches!(&tree, TokenTree::Punct(p) if p.as_char() == ',');
        if is_comma {
            parts.push(current);
            current = TokenStream::new();
        } else {
            current.extend(std::iter::once(tree));
        }
    }
    if !current.is_empty() {
        parts.push(current);
    }
    parts
}

fn map_macro(mac: &syn::Macro, span: Span, file: &str) -> Value {
    let macro_path = syn_path_to_string(&mac.path);
    let raw_tokens = truncate_text(&mac.tokens.to_string(), MAX_RAW_TOKENS);
    let mut arguments = Vec::new();
    let mut unparsed = false;
    for (idx, fragment) in split_top_level_tokens(&mac.tokens).into_iter().enumerate() {
        match syn::parse2::<Expr>(fragment.clone()) {
            Ok(expr) => arguments.push(map_expr(&expr, file)),
            Err(_) => match syn::parse2::<Lit>(fragment) {
                Ok(lit) => arguments.push(map_lit(&lit, span, file)),
                Err(_) => {
                    unparsed = true;
                    arguments.push(identifier(
                        &format!("__macro_token_{}", idx),
                        span,
                        file,
                        json!({
                            "rawTokens": raw_tokens,
                            "unparsedMacroToken": true
                        }),
                    ));
                }
            },
        }
    }

    let is_known_format = matches!(
        macro_path.as_str(),
        "format" | "format_args" | "println" | "print" | "eprintln" | "eprint"
    );
    let mut meta = Map::new();
    meta.insert("isMacro".into(), Value::Bool(true));
    meta.insert("macroPath".into(), Value::String(macro_path.clone()));
    meta.insert("rawTokens".into(), Value::String(raw_tokens.clone()));
    if unparsed {
        meta.insert("unparsed".into(), Value::Bool(true));
    }

    if is_known_format {
        let format_string = arguments.iter().find_map(|arg| {
            if arg.get("type").and_then(Value::as_str) == Some("Literal")
                && arg.get("literalType").and_then(Value::as_str) == Some("string")
            {
                arg.get("value").and_then(Value::as_str).map(str::to_string)
            } else {
                None
            }
        });
        if let Some(fmt) = &format_string {
            meta.insert("formatString".into(), Value::String(fmt.clone()));
            for capture in extract_format_captures(fmt) {
                let already_explicit = arguments.iter().any(|arg| {
                    arg.get("type").and_then(Value::as_str) == Some("Identifier")
                        && arg.get("name").and_then(Value::as_str) == Some(capture.as_str())
                });
                if !already_explicit {
                    arguments.push(identifier(
                        &capture,
                        span,
                        file,
                        json!({ "implicit": true }),
                    ));
                }
            }
        }
    }

    let callee = if mac.path.segments.len() == 1 {
        identifier(
            &macro_path,
            mac.path
                .segments
                .first()
                .map(|s| s.ident.span())
                .unwrap_or(span),
            file,
            empty_meta(),
        )
    } else {
        path_to_expr(&mac.path, span, file)
            .unwrap_or_else(|| identifier(&macro_path, span, file, empty_meta()))
    };
    call_expr(callee, arguments, span, file, Value::Object(meta))
}

fn extract_format_captures(fmt: &str) -> Vec<String> {
    let chars: Vec<char> = fmt.chars().collect();
    let mut out = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        if chars[i] == '{' {
            if i + 1 < chars.len() && chars[i + 1] == '{' {
                i += 2;
                continue;
            }
            let start = i + 1;
            let mut end = start;
            while end < chars.len() && chars[end] != '}' && chars[end] != ':' {
                end += 1;
            }
            let name: String = chars[start..end].iter().collect();
            let name = name.trim();
            if !name.is_empty()
                && !name.chars().all(|c| c.is_ascii_digit())
                && is_ident_like(name)
                && !out.iter().any(|x| x == name)
            {
                out.push(name.to_string());
            }
            i = end;
        } else if chars[i] == '}' && i + 1 < chars.len() && chars[i + 1] == '}' {
            i += 2;
            continue;
        } else {
            i += 1;
        }
    }
    out
}

fn is_ident_like(s: &str) -> bool {
    let mut chars = s.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    (first == '_' || first.is_alphabetic()) && chars.all(|c| c == '_' || c.is_alphanumeric())
}

fn binop_to_str(op: &BinOp) -> &'static str {
    match op {
        BinOp::Add(_) => "+",
        BinOp::Sub(_) => "-",
        BinOp::Mul(_) => "*",
        BinOp::Div(_) => "/",
        BinOp::Rem(_) => "%",
        BinOp::And(_) => "&&",
        BinOp::Or(_) => "||",
        BinOp::BitXor(_) => "^",
        BinOp::BitAnd(_) => "&",
        BinOp::BitOr(_) => "|",
        BinOp::Shl(_) => "<<",
        BinOp::Shr(_) => ">>",
        BinOp::Eq(_) => "==",
        BinOp::Lt(_) => "<",
        BinOp::Le(_) => "<=",
        BinOp::Ne(_) => "!=",
        BinOp::Ge(_) => ">=",
        BinOp::Gt(_) => ">",
        BinOp::AddAssign(_) => "+=",
        BinOp::SubAssign(_) => "-=",
        BinOp::MulAssign(_) => "*=",
        BinOp::DivAssign(_) => "/=",
        BinOp::RemAssign(_) => "%=",
        BinOp::BitXorAssign(_) => "^=",
        BinOp::BitAndAssign(_) => "&=",
        BinOp::BitOrAssign(_) => "|=",
        BinOp::ShlAssign(_) => "<<=",
        BinOp::ShrAssign(_) => ">>=",
        _ => "+",
    }
}

fn is_assign_op(op: &str) -> bool {
    matches!(
        op,
        "=" | "+=" | "-=" | "*=" | "/=" | "%=" | "&=" | "|=" | "^=" | "<<=" | ">>="
    )
}

#[allow(dead_code)]
fn _unused_imports_guard(_: &LocalInit) {}
