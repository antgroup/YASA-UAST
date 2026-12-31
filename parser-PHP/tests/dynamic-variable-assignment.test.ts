import 'mocha';
import { strict as assert } from 'node:assert';
import * as UAST from '@ant-yasa/uast-spec';
import { init, parse } from '../src/parser';

function assignments(source: string) {
    const unit = parse('<?php\n' + source, { sourcefile: 'variables.php' });
    assert.ok(UAST.isCompileUnit(unit));
    return unit.body.map(statement => {
        const expr = UAST.isExpressionStatement(statement) ? statement.expression : statement;
        assert.ok(UAST.isAssignmentExpression(expr));
        assert.ok(UAST.isLVal(expr.left));
        return expr;
    });
}

describe('PHP dynamic variable assignments', () => {
    before(async () => { await init(); });

    it('keeps a string name equivalent to a direct variable target', () => {
        const [literal, direct] = assignments('${"label"} = "item"; $label = "item";');
        assert.ok(UAST.isIdentifier(literal.left) && UAST.isIdentifier(direct.left));
        assert.ok(UAST.isLiteral(literal.right));
        assert.equal(literal.left.name, direct.left.name);
        assert.equal(literal.left.name, 'label');
        assert.equal(literal.right.value, 'item');
    });

    it('retains a computed name and the statement after the assignment', () => {
        const [write, next] = assignments('${"item_" . $index} = $entry;\n$after = 5;');
        assert.ok(UAST.isMemberAccess(write.left) && UAST.isIdentifier(write.right));
        assert.ok(UAST.isIdentifier(next.left));
        assert.equal(write.left.computed, true);
        assert.ok(UAST.isBinaryExpression(write.left.property));
        assert.ok(UAST.isLiteral(write.left.property.left) && UAST.isIdentifier(write.left.property.right));
        assert.equal(write.left.property.left.value, 'item_');
        assert.equal(write.left.property.right.name, 'index');
        assert.equal(write.right.name, 'entry');
        assert.equal(next.left.name, 'after');
        assert.equal(next.loc.start.line, 3);
    });

    it('distinguishes a nested array lookup from a simple variable variable', () => {
        const [nested, simple] = assignments('${"name_" . $row["id"]} = 1; $$field = 2;');
        assert.ok(UAST.isMemberAccess(nested.left) && UAST.isBinaryExpression(nested.left.property));
        const key = nested.left.property.right;
        assert.ok(UAST.isMemberAccess(key) && UAST.isIdentifier(key.object) && UAST.isLiteral(key.property));
        assert.equal(key.object.name, 'row');
        assert.equal(key.property.value, 'id');
        assert.ok(UAST.isIdentifier(simple.left));
        assert.equal(simple.left.name, 'field');
    });
});
