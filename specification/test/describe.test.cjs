const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const test = require("node:test");
const spec = require("../dist/index.js");

function run(...args) {
  return spawnSync(process.execPath, [path.resolve(__dirname, "../scripts/describe.mjs"), ...args], {
    encoding: "utf8",
  });
}

function json(...args) {
  const result = run(...args, "--json");
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test("list and alias membership come from the compiled specification", () => {
  const catalog = json();
  assert.deepEqual(catalog.nodes, Object.keys(spec.NODE_FIELDS).sort());
  assert.deepEqual(catalog.aliases, Object.keys(spec.FLIPPED_ALIAS_KEYS).sort());
  for (const alias of catalog.aliases) {
    const members = catalog.nodes.filter(name => spec.ALIAS_KEYS[name].includes(alias));
    assert.deepEqual(json(alias), { alias, nodes: members });
  }
});

test("builder order, visitor keys and field metadata stay distinct", () => {
  const entry = json("FunctionDefinition");
  assert.deepEqual(entry.builderKeys, spec.BUILDER_KEYS.FunctionDefinition);
  assert.deepEqual(entry.visitorKeys, spec.VISITOR_KEYS.FunctionDefinition);
  assert.equal(entry.fields.find(f => f.name === "id").optional, true);
  assert.equal(entry.fields.find(f => f.name === "parameters").type, "Array<VariableDeclaration>");
  assert.match(run("MemberAccess").stdout, /computed: boolean = false/);
});

test("invalid requests do not write partial JSON", () => {
  for (const args of [["constructor"], ["--typo"], ["Identifier", "Loop"]]) {
    const result = run(...args, "--json");
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    assert.ok(result.stderr);
  }
});
