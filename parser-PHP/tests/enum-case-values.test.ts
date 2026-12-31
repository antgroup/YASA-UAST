import 'mocha';
import * as assert from 'assert';
import { init, parse } from '../src/parser';

describe('enum case values', () => {
    before(async () => { await init(); });

    function cases(source: string) {
        const unit = parse('<?php ' + source, { sourcefile: 'enum.php' });
        return unit.body[0].body;
    }

    it('keeps named constants and integer expressions', () => {
        const [ok, fallback, flag] = cases(
            'enum Code: int { case Ok = 0; case Fallback = DEFAULT_CODE; case Flag = 1 << 2; }'
        );
        assert.strictEqual(ok.init.value, 0);
        assert.strictEqual(fallback.id.name, 'Fallback');
        assert.strictEqual(fallback.init.type, 'Identifier');
        assert.strictEqual(fallback.init.name, 'DEFAULT_CODE');
        assert.strictEqual(flag.init.type, 'BinaryExpression');
    });

    it('selects the value after attributes and comments', () => {
        const [open, closed] = cases(
            "enum State: string { #[Label('new')] case Open = 'open'; case Closed = /* final */ 'closed'; }"
        );
        assert.strictEqual(open.init.value, 'open');
        assert.strictEqual(closed.init.value, 'closed');
    });

    it('leaves attributed unit cases without an initializer', () => {
        const [red, blue] = cases('enum Color { #[DefaultColor] case Red; case Blue; }');
        assert.strictEqual(red.init, null);
        assert.strictEqual(blue.init, null);
    });
});
