const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const test = require("node:test");

const cli = join(__dirname, "../scripts/query-uast.mjs");
const identifier = name => ({ type: "Identifier", name });
const unit = {
  type: "CompileUnit",
  body: [
    { type: "FunctionDefinition", id: identifier("read"),
      loc: { sourcefile: "lib.js", start: { line: 4, column: 2 } } },
    { type: "FunctionDefinition", id: identifier("write") },
  ],
  _meta: { copy: identifier("read") },
};

function query(t, input, ...args) {
  const dir = mkdtempSync(join(tmpdir(), "uast query "));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "snapshot.json");
  const data = JSON.stringify(input);
  writeFileSync(file, data);
  const result = spawnSync(process.execPath, [cli, file, ...args], { encoding: "utf8" });
  assert.equal(readFileSync(file, "utf8"), data);
  return result;
}

function matches(t, input, ...args) {
  const result = query(t, input, ...args, "--json");
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test("filters declarations by exact name and keeps their source position", t => {
  assert.deepEqual(matches(t, unit, "FunctionDefinition", "--name", "read"), [{
    path: "/body/0", type: "FunctionDefinition", name: "read",
    sourcefile: "lib.js", start: { line: 4, column: 2 },
  }]);
  assert.deepEqual(matches(t, unit, "FunctionDefinition", "--name", "Read"), []);
});

test("visits declaration ids but ignores metadata copies", t => {
  const ids = matches(t, unit, "Identifier");
  assert.deepEqual(ids.map(item => item.path), ["/body/0/id", "/body/1/id"]);
  assert.equal(matches(t, identifier("root"), "Identifier")[0].path, "");
});

test("escapes package and file segments in Go JSON pointers", t => {
  const pkg = { files: { "src/~a.go": { node: unit } } };
  const data = { packageInfo: { subs: { "/": pkg } } };
  const [match] = matches(t, data, "FunctionDefinition", "--name", "write");
  assert.equal(match.path, "/packageInfo/subs/~1/files/src~1~0a.go/node/body/1");
});

test("provides a readable location when JSON is not requested", t => {
  const result = query(t, unit, "FunctionDefinition", "--name", "read");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), "lib.js:4:2\tFunctionDefinition\tread\t/body/0");
});

test("reports unsupported input, misspelled types and incomplete options", t => {
  for (const [data, ...args] of [[{}, "Identifier"], [unit, "Identifer"],
    [{ packageInfo: { files: true } }, "Identifier"], [{ packageInfo: { subs: [] } }, "Identifier"],
    [unit, "constructor"], [unit, "Identifier", "--name"]]) {
    const result = query(t, data, ...args);
    assert.equal(result.status, 1);
    assert.ok(result.stderr.trim());
    assert.equal(result.stdout, "");
  }
});
