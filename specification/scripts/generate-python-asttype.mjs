import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const outputDir = fileURLToPath(new URL("../../parser-Python/uast/", import.meta.url));
const target = path.join(outputDir, "asttype_generated.py");

function check(expected) {
  let current;
  try {
    current = fs.readFileSync(target, "utf8").replace(/\r\n/g, "\n");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    console.error("Missing " + target);
    return 1;
  }
  if (current === expected) {
    console.log("asttype_generated.py is up to date.");
    return 0;
  }

  const before = current.split("\n");
  const after = expected.split("\n");
  let index = 0;
  while (before[index] === after[index]) index++;
  console.error(target + ":" + (index + 1) + " differs from the compiled specification");
  console.error("  current: " + (before[index] ?? "<EOF>"));
  console.error("  generated: " + (after[index] ?? "<EOF>"));
  return 1;
}

async function main(args) {
  const [mode] = args;
  const usage = "Usage: npm run generate-python-asttype -- [--check | --stdout]";
  if (args.length > 1 || (args.length && !["--check", "--stdout", "--help"].includes(mode))) {
    throw new Error(usage);
  }
  if (mode === "--help") {
    console.log(usage);
    return 0;
  }

  const { default: generate, renderAstTypes } = await import("./generators/ast-types-python.js");
  if (mode === "--check") return check(renderAstTypes());
  if (mode === "--stdout") process.stdout.write(renderAstTypes());
  else generate(outputDir);
  return 0;
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
