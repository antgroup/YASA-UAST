import { existsSync } from "node:fs";
import stringifyValidator from "./utils/stringifyValidator.js";

const args = process.argv.slice(2);
const usage = "npm run --silent describe -- [NodeOrAlias] [--json]";
if (args.includes("--help")) {
  console.log(usage);
  process.exit(0);
}
const names = args.filter(arg => arg !== "--json");
if (names.length > 1 || names[0]?.startsWith("-")) {
  console.error(usage);
  process.exit(2);
}
if (!existsSync(new URL("../dist/index.js", import.meta.url))) {
  console.error("Missing dist/index.js. Run npm run build in specification first.");
  process.exit(1);
}

const { default: spec } = await import("../dist/index.js");
const nodes = Object.keys(spec.NODE_FIELDS).sort();
const aliases = Object.keys(spec.FLIPPED_ALIAS_KEYS).sort();

function describe(name) {
  if (!name) return { nodes, aliases };
  if (aliases.includes(name)) {
    return { alias: name, nodes: [...spec.FLIPPED_ALIAS_KEYS[name]].sort() };
  }
  if (!nodes.includes(name)) {
    console.error("Unknown node or alias: " + name + ". Omit the name to list available entries.");
    process.exit(2);
  }
  const fields = Object.entries(spec.NODE_FIELDS[name]).map(([key, field]) => ({
    name: key,
    type: String(stringifyValidator(field.validate, "")),
    optional: Boolean(field.optional),
    default: field.default,
  }));
  return {
    node: name,
    builderKeys: spec.BUILDER_KEYS[name],
    visitorKeys: spec.VISITOR_KEYS[name],
    aliases: spec.ALIAS_KEYS[name],
    fields,
  };
}

function format(entry) {
  if (entry.alias) return entry.alias + ": " + entry.nodes.join(", ");
  if (!entry.node) {
    return "Nodes: " + nodes.join(", ") + "\nAliases: " + aliases.join(", ");
  }
  return [
    entry.node,
    "Builder keys: " + entry.builderKeys.join(", "),
    "Visitor keys: " + entry.visitorKeys.join(", "),
    "Aliases: " + entry.aliases.join(", "),
    ...entry.fields.map(field =>
      "  " + field.name + (field.optional ? "?" : "") + ": " + field.type +
      (field.default == null ? "" : " = " + JSON.stringify(field.default))
    ),
  ].join("\n");
}

const entry = describe(names[0]);
console.log(args.includes("--json") ? JSON.stringify(entry, null, 2) : format(entry));
