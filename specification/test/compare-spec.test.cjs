const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");

function run(status, ...args) {
  const cli = path.resolve(__dirname, "../scripts/compare-spec.mjs");
  const result = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });
  assert.equal(result.status, status, result.stderr);
  return result.stdout;
}

function baseline(t, content) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "spec diff-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "before.json");
  fs.writeFileSync(file, content);
  return file;
}

test("snapshots are deterministic and self-comparison is clean", t => {
  const snapshot = run(0, "--snapshot");
  assert.equal(snapshot, run(0, "--snapshot"));
  assert.deepEqual(JSON.parse(run(0, baseline(t, snapshot), "--json")), []);
});

test("reports node and field membership, defaults, types and positional order", t => {
  const snapshot = JSON.parse(run(0, "--snapshot"));
  const nodes = snapshot.nodes;
  nodes.OldNode = nodes.Identifier;
  delete nodes.Identifier;
  delete nodes.WhileStatement.fields.isPostTest;
  nodes.MemberAccess.fields.computed.default = true;
  nodes.FunctionDefinition.builderKeys.reverse();
  nodes.FunctionDefinition.visitorKeys.reverse();
  nodes.AssignmentExpression.fields.operator.type = "old";
  const file = baseline(t, JSON.stringify(snapshot));
  const changes = JSON.parse(run(1, file, "--json"));
  assert.deepEqual(changes.map(c => [c.kind, c.path]), [
    ["changed", "AssignmentExpression.fields.operator.type"],
    ["changed", "FunctionDefinition.builderKeys"],
    ["changed", "FunctionDefinition.visitorKeys"],
    ["added", "Identifier"],
    ["changed", "MemberAccess.fields.computed.default"],
    ["removed", "OldNode"],
    ["added", "WhileStatement.fields.isPostTest"],
  ]);
  assert.equal(changes[4].before, true);
  assert.equal(changes[4].after, false);
  assert.match(run(1, file), /removed OldNode/);
});

test("invalid input is distinct from a difference and never emits partial JSON", t => {
  const invalid = JSON.parse(run(0, "--snapshot"));
  delete invalid.nodes.Identifier.fields.name.optional;
  for (const text of ["{", "{}", JSON.stringify(invalid)]) {
    assert.equal(run(2, baseline(t, text), "--json"), "");
  }
  assert.equal(run(2, "--unknown"), "");
});
