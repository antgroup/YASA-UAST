import fs from "node:fs";
import { isDeepStrictEqual } from "node:util";
import stringifyValidator from "./utils/stringifyValidator.js";

const usage = "node scripts/compare-spec.mjs (--snapshot | <baseline.json> [--json])";
const format = "uast-spec-contract-v1";

// Keep positional lists ordered. Alias membership and field declaration order
// do not depend on the order in which definition modules were loaded.
function snapshot(spec) {
  const nodes = {};
  for (const name of Object.keys(spec.NODE_FIELDS).sort()) {
    const definitions = spec.NODE_FIELDS[name];
    const fields = {};
    for (const key of Object.keys(definitions).sort()) {
      const field = definitions[key];
      fields[key] = {
        type: String(stringifyValidator(field.validate, "")),
        optional: Boolean(field.optional),
        default: field.default ?? null,
      };
    }
    nodes[name] = {
      builderKeys: spec.BUILDER_KEYS[name],
      visitorKeys: spec.VISITOR_KEYS[name],
      aliases: [...spec.ALIAS_KEYS[name]].sort(),
      fields,
    };
  }
  return { format, nodes };
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validate(baseline) {
  if (baseline?.format !== format || !isRecord(baseline.nodes)) {
    throw new Error("Expected a " + format + " snapshot");
  }
  for (const [name, node] of Object.entries(baseline.nodes)) {
    for (const key of ["builderKeys", "visitorKeys", "aliases"]) {
      if (!Array.isArray(node?.[key]) || !node[key].every(v => typeof v === "string")) {
        throw new Error("Invalid " + name + "." + key);
      }
    }
    if (!isRecord(node.fields)) throw new Error("Invalid fields for " + name);
    for (const [key, field] of Object.entries(node.fields)) {
      if (typeof field?.type !== "string" || typeof field.optional !== "boolean" ||
          !Object.hasOwn(field, "default")) {
        throw new Error("Invalid field " + name + "." + key);
      }
    }
  }
}

// Report a new/removed node or field once rather than listing all its children.
function compare(before, after, changes, prefix = "") {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const key of [...keys].sort()) {
    const path = prefix ? prefix + "." + key : key;
    if (!Object.hasOwn(before, key)) {
      changes.push({ path, kind: "added", after: after[key] });
    } else if (!Object.hasOwn(after, key)) {
      changes.push({ path, kind: "removed", before: before[key] });
    } else if (isRecord(before[key]) && isRecord(after[key])) {
      compare(before[key], after[key], changes, path);
    } else if (!isDeepStrictEqual(before[key], after[key])) {
      changes.push({ path, kind: "changed", before: before[key], after: after[key] });
    }
  }
}

function display(value) {
  return typeof value === "string" ? value : JSON.stringify(value);
}

async function main([input, option, ...rest]) {
  if (input === "--help") {
    console.log(usage);
    return 0;
  }
  if (!input || rest.length || (option && option !== "--json") ||
      (input.startsWith("-") && (input !== "--snapshot" || option))) {
    throw new Error(usage);
  }
  const entry = new URL("../dist/index.js", import.meta.url);
  if (!fs.existsSync(entry)) throw new Error("Run npm run build in specification first");
  const current = snapshot((await import(entry)).default);
  if (input === "--snapshot") {
    console.log(JSON.stringify(current, null, 2));
    return 0;
  }

  const baseline = JSON.parse(fs.readFileSync(input, "utf8"));
  validate(baseline);
  const changes = [];
  compare(baseline.nodes, current.nodes, changes);
  if (option === "--json") {
    console.log(JSON.stringify(changes, null, 2));
  } else {
    console.log(changes.length + " specification change(s)");
    for (const change of changes) {
      console.log(change.kind + " " + change.path);
      if (change.kind === "changed") {
        console.log("  - " + display(change.before));
        console.log("  + " + display(change.after));
      }
    }
  }
  return changes.length ? 1 : 0;
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
