import { readFileSync } from "node:fs";
import t from "../dist/index.js";

const usage = "node scripts/query-uast.mjs <snapshot.json> <NodeType> [--name NAME] [--json]";
const isType = type => typeof type === "string" && Object.hasOwn(t.NODE_FIELDS, type);
const escapeKey = key => key.replace(/~/g, "~0").replace(/\//g, "~1");

function query(root, type, name) {
  const matches = [];

  function visit(node, path) {
    if (!isType(node?.type)) return;
    const id = node.type === "Identifier" ? node : node.id;
    const label = id?.type === "Identifier" ? id.name : undefined;
    if (node.type === type && (name === undefined || label === name)) {
      const { sourcefile, start } = node.loc ?? {};
      matches.push({ path, type, name: label, sourcefile, start });
    }
    // Include declared fields such as function ids even if a visitor skips
    // them. Do not descend into arbitrary objects in metadata or locations.
    for (const field of Object.keys(t.NODE_FIELDS[node.type])) {
      const child = node[field];
      if (!child || typeof child !== "object") continue;
      const childPath = path + "/" + escapeKey(field);
      if (Array.isArray(child)) {
        child.forEach((item, index) => visit(item, childPath + "/" + index));
      } else {
        visit(child, childPath);
      }
    }
  }

  function visitPackage(pkg, path) {
    const maps = [pkg?.files, pkg?.subs].filter(value => value != null);
    if (!maps.length || maps.some(value => typeof value !== "object" || Array.isArray(value))) {
      throw new Error("Invalid Go package at " + path);
    }
    for (const [file, entry] of Object.entries(pkg.files ?? {})) {
      const pointer = path + "/files/" + escapeKey(file) + "/node";
      if (!isType(entry?.node?.type)) throw new Error("Expected a UAST node at " + pointer);
      visit(entry.node, pointer);
    }
    for (const [key, sub] of Object.entries(pkg.subs ?? {})) {
      visitPackage(sub, path + "/subs/" + escapeKey(key));
    }
  }

  if (isType(root?.type)) visit(root, "");
  else if (root?.packageInfo) visitPackage(root.packageInfo, "/packageInfo");
  else throw new Error("Expected a UAST node or a Go packageInfo snapshot");
  return matches;
}

function main([file, type, ...args]) {
  if (file === "--help") return console.log(usage);
  if (!file || !type) throw new Error(usage);
  if (!isType(type)) throw new Error("Unknown concrete node type: " + type);
  let name;
  let json = false;
  while (args.length) {
    const arg = args.shift();
    if (arg === "--json") json = true;
    else if (arg === "--name" && args.length && !args[0].startsWith("--")) name = args.shift();
    else throw new Error(usage);
  }
  const root = JSON.parse(readFileSync(file, "utf8"));
  const matches = query(root, type, name);
  if (json) return console.log(JSON.stringify(matches, null, 2));
  for (const { path, name, sourcefile, start } of matches) {
    const location = [sourcefile ?? file, start?.line, start?.column].filter(v => v != null);
    console.log([location.join(":"), type, name ?? "", path || "(root)"].join("\t"));
  }
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
