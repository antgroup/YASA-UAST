//! uast4rs: Rust -> YASA UAST parser.
//!
//! Usage:
//!   uast4rs --rootDir <dir> --output <json> [--metadata <cargo-metadata.json>]
//!           [--no-cargo-metadata]
//!   uast4rs --rootDir <file.rs> --output <json> --singleFileParse
//!
//! The parser only reads source text and (optionally) runs
//! `cargo metadata --no-deps --offline`; it never builds or executes target code.

mod cargo_meta;
mod parser;
mod uast;

use std::fs;
use std::path::{Path, PathBuf};

use serde_json::Value;

struct CliArgs {
    root_dir: Option<PathBuf>,
    output: Option<PathBuf>,
    metadata: Option<PathBuf>,
    single: bool,
    no_cargo_metadata: bool,
    parallel: usize,
    verbose: bool,
    version: bool,
    help: bool,
}

fn usage() -> &'static str {
    "Usage:\n  uast4rs --rootDir <dir|file> --output <path> [--singleFileParse]\n          [--metadata <cargo-metadata.json>] [--no-cargo-metadata]\n          [-j <n>] [-v] [--version] [--help]\n\nOptions:\n  --rootDir <path>            Project directory or single .rs file\n  --output <path>             Output JSON path, '-' for stdout\n  --singleFileParse[=bool]    Parse a single .rs file\n  --metadata <json>           Use precomputed cargo metadata JSON\n  --no-cargo-metadata         Skip cargo metadata and use directory scan\n  -j, --parallel <n>          Parallel workers hint (currently single-threaded)\n  -v, --verbose               Print progress information\n  --version                   Print version\n  --help                      Show this help"
}

fn take_value(arg: &str, key: &str) -> Option<String> {
    let eq = arg.find('=')?;
    let (k, v) = arg.split_at(eq);
    if k == key {
        Some(v[1..].to_string())
    } else {
        None
    }
}

fn parse_bool_value(value: &str) -> Option<bool> {
    match value.to_ascii_lowercase().as_str() {
        "true" | "t" | "yes" | "y" | "1" => Some(true),
        "false" | "f" | "no" | "n" | "0" => Some(false),
        _ => None,
    }
}

fn parse_parallel_value(value: &str) -> Result<usize, String> {
    match value.parse::<usize>() {
        Ok(n) if n >= 1 => Ok(n),
        _ => Err(format!("--parallel must be >= 1, got: {}", value)),
    }
}

fn assign_path_arg(args: &mut CliArgs, key: &str, val: PathBuf) {
    match key {
        "--rootDir" => args.root_dir = Some(val),
        "--output" => args.output = Some(val),
        "--metadata" => args.metadata = Some(val),
        _ => {}
    }
}

fn parse_args() -> Result<CliArgs, String> {
    let mut args = CliArgs {
        root_dir: None,
        output: None,
        metadata: None,
        single: false,
        no_cargo_metadata: false,
        parallel: 1,
        verbose: false,
        version: false,
        help: false,
    };
    let raw: Vec<String> = std::env::args().skip(1).collect();
    let mut i = 0;
    while i < raw.len() {
        let arg = &raw[i];
        if arg == "--help" || arg == "-h" {
            args.help = true;
            i += 1;
            continue;
        }
        if arg == "--version" || arg == "-V" {
            args.version = true;
            i += 1;
            continue;
        }
        if arg == "--verbose" || arg == "-v" {
            args.verbose = true;
            i += 1;
            continue;
        }
        if arg == "--no-cargo-metadata" {
            args.no_cargo_metadata = true;
            i += 1;
            continue;
        }
        if arg == "--singleFileParse" {
            if let Some(next) = raw.get(i + 1) {
                if let Some(value) = parse_bool_value(next) {
                    args.single = value;
                    i += 2;
                    continue;
                }
            }
            args.single = true;
            i += 1;
            continue;
        }
        if let Some(value) = take_value(arg, "--singleFileParse") {
            args.single = parse_bool_value(&value)
                .ok_or_else(|| format!("invalid boolean for --singleFileParse: {}", value))?;
            i += 1;
            continue;
        }
        if arg == "-j" || arg == "--parallel" {
            let Some(next) = raw.get(i + 1) else {
                return Err(format!("missing value for {}", arg));
            };
            args.parallel = parse_parallel_value(next)?;
            i += 2;
            continue;
        }
        if let Some(value) = take_value(arg, "--parallel").or_else(|| take_value(arg, "-j")) {
            args.parallel = parse_parallel_value(&value)?;
            i += 1;
            continue;
        }
        if let Some(value) = arg.strip_prefix("-j").filter(|v| !v.is_empty()) {
            args.parallel = parse_parallel_value(value)?;
            i += 1;
            continue;
        }

        let path_keys = ["--rootDir", "--output", "--metadata"];
        let mut matched = false;
        for key in path_keys {
            if arg == key {
                if i + 1 >= raw.len() {
                    return Err(format!("missing value for {}", key));
                }
                assign_path_arg(&mut args, key, PathBuf::from(&raw[i + 1]));
                i += 2;
                matched = true;
                break;
            }
            if let Some(value) = take_value(arg, key) {
                assign_path_arg(&mut args, key, PathBuf::from(value));
                i += 1;
                matched = true;
                break;
            }
        }
        if matched {
            continue;
        }
        return Err(format!("unknown argument: {}", arg));
    }
    Ok(args)
}

fn write_output(output: Option<&Path>, value: &Value) -> Result<(), String> {
    let text = serde_json::to_string(value).map_err(|e| e.to_string())?;
    match output {
        None => {
            println!("{}", text);
            Ok(())
        }
        Some(p) if p == Path::new("-") => {
            println!("{}", text);
            Ok(())
        }
        Some(p) => {
            if let Some(parent) = p.parent() {
                if !parent.as_os_str().is_empty() {
                    fs::create_dir_all(parent)
                        .map_err(|e| format!("failed to create {}: {}", parent.display(), e))?;
                }
            }
            fs::write(p, text + "\n").map_err(|e| format!("failed to write {}: {}", p.display(), e))
        }
    }
}

fn main() {
    let args = match parse_args() {
        Ok(a) => a,
        Err(e) => {
            eprintln!("uast4rs: {}", e);
            eprintln!("{}", usage());
            std::process::exit(1);
        }
    };
    if args.help {
        println!("{}", usage());
        return;
    }
    if args.version {
        println!(
            "uast4rs {} (uast specification 0.1.64)",
            env!("CARGO_PKG_VERSION")
        );
        return;
    }
    let Some(root_dir) = args.root_dir.as_deref() else {
        eprintln!("uast4rs: --rootDir is required");
        eprintln!("{}", usage());
        std::process::exit(1);
    };
    if !root_dir.exists() {
        eprintln!("uast4rs: --rootDir does not exist: {}", root_dir.display());
        std::process::exit(1);
    }
    let is_single = args.single || root_dir.is_file();
    if args.verbose {
        eprintln!(
            "uast4rs: parsing {} (mode={}, parallel={})",
            root_dir.display(),
            if is_single { "single" } else { "project" },
            args.parallel
        );
    }
    let result = if is_single {
        if !root_dir.is_file() {
            eprintln!("uast4rs: --singleFileParse requires --rootDir to be a .rs file");
            std::process::exit(1);
        }
        let (edition, inferred) = cargo_meta::default_single_edition();
        parser::parse_single_file(root_dir, edition, inferred)
    } else {
        let workspace =
            cargo_meta::load_workspace(root_dir, args.metadata.as_deref(), args.no_cargo_metadata);
        Ok(parser::parse_project(root_dir, &workspace))
    };
    match result {
        Ok(value) => {
            if let Err(e) = write_output(args.output.as_deref(), &value) {
                eprintln!("uast4rs: {}", e);
                std::process::exit(1);
            }
            if args.verbose {
                eprintln!("uast4rs: done");
            }
        }
        Err(e) => {
            eprintln!("uast4rs: parse failed: {}", e);
            std::process::exit(1);
        }
    }
}
