const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");

function fixture(t) {
  const root = path.resolve(__dirname, "..");
  const dir = fs.mkdtempSync(path.join(root, "python types-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const spec = path.join(dir, "specification");
  fs.mkdirSync(spec);
  for (const name of ["scripts", "dist", "package.json"]) {
    fs.cpSync(path.join(root, name), path.join(spec, name), { recursive: true });
  }
  const output = path.join(dir, "parser-Python/uast/asttype_generated.py");
  function run(status, ...args) {
    const cli = path.join(spec, "scripts/generate-python-asttype.mjs");
    const result = spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: "utf8" });
    assert.equal(result.status, status, result.stderr);
    return result;
  }
  return { output, run, spec };
}

test("preview and check do not create directories, default mode still generates", t => {
  const { output, run } = fixture(t);
  assert.match(run(1, "--check").stderr, /Missing/);
  const preview = run(0, "--stdout").stdout;
  assert.match(preview, /class Identifier\b/);
  assert.equal(fs.existsSync(path.dirname(output)), false);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  run(0);
  assert.equal(fs.readFileSync(output, "utf8"), preview);
  run(0, "--check");
});

test("check ignores CRLF but reports the first changed line and missing final newline", t => {
  const { output, run } = fixture(t);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  const preview = run(0, "--stdout").stdout;
  const crlf = preview.replace(/\n/g, "\r\n");
  fs.writeFileSync(output, crlf);
  run(0, "--check");
  assert.equal(fs.readFileSync(output, "utf8"), crlf);
  const modified = preview.replace("\n", "\n# local edit\n");
  fs.writeFileSync(output, modified);
  assert.match(run(1, "--check").stderr, /asttype_generated\.py:2 differs/);
  assert.equal(run(0, "--stdout").stdout, preview);
  assert.equal(fs.readFileSync(output, "utf8"), modified);
  fs.writeFileSync(output, preview.slice(0, -1));
  assert.match(run(1, "--check").stderr, /<EOF>/);
});

test("invalid modes and missing build fail without overwriting the file", t => {
  const { output, run, spec } = fixture(t);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, "local");
  run(2, "--check", "--stdout");
  run(2, "--chek");
  fs.renameSync(path.join(spec, "dist"), path.join(spec, "old-dist"));
  run(2, "--check");
  assert.equal(fs.readFileSync(output, "utf8"), "local");
});
