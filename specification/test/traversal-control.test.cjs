const test = require("node:test");
const assert = require("node:assert/strict");
const t = require("..");

function tree() {
  return t.sequence([
    t.binaryExpression("+", t.identifier("left"), t.identifier("right")),
    t.identifier("last"),
  ]);
}

for (const walk of [t.traverse, t.traverseFast]) {
  test(`${walk.name}: skip children and keep later siblings`, () => {
    const seen = [];
    walk(tree(), node => {
      seen.push(node.name || node.type);
      if (node.type === "BinaryExpression") return t.TRAVERSE_SKIP;
    });
    assert.deepEqual(seen, ["Sequence", "BinaryExpression", "last"]);
  });

  test(`${walk.name}: stop crosses scalar and array edges`, () => {
    const names = [];
    walk(tree(), node => {
      if (node.type !== "Identifier") return;
      names.push(node.name);
      return t.TRAVERSE_STOP;
    });
    assert.deepEqual(names, ["left"]);
  });

  test(`${walk.name}: unrelated return values and nested traversals are independent`, () => {
    const seen = [];
    walk(tree(), node => {
      if (node.type === "Sequence") {
        walk(tree(), () => t.TRAVERSE_STOP);
        return false;
      }
      if (node.type === "Identifier") return seen.push(node.name);
      return Symbol("TRAVERSE_SKIP");
    });
    assert.deepEqual(seen, ["left", "right", "last"]);
  });
}

test("skip runs the matching exit; stop from exit ends all callbacks", () => {
  const events = [];
  const state = {};
  let ancestors;
  t.traverse(tree(), {
    enter(node, path, current) {
      assert.equal(current, state);
      events.push("+" + node.type);
      if (node.type === "BinaryExpression") {
        ancestors = path;
        assert.equal(path[0].index, 0);
        return t.TRAVERSE_SKIP;
      }
    },
    exit(node, path) {
      events.push("-" + node.type);
      if (node.type === "BinaryExpression") {
        assert.equal(path[0].key, "expressions");
        return t.TRAVERSE_STOP;
      }
    },
  }, state);
  assert.deepEqual(events, ["+Sequence", "+BinaryExpression", "-BinaryExpression"]);
  assert.deepEqual(ancestors, []);
});

test("stop on entry does not invoke pending exit handlers", () => {
  const exits = [];
  t.traverse(tree(), {
    enter(node) {
      if (node.name === "left") return t.TRAVERSE_STOP;
    },
    exit(node) { exits.push(node.type); },
  });
  assert.deepEqual(exits, []);
});
