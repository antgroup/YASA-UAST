import { strict as assert } from 'assert';
import { parse } from '../parser';

function literal(expression: string) {
    const source = 'class T { String s = ' + expression + '; }';
    const tree = JSON.parse(JSON.stringify(parse(source, { sourcefile: 'T.java' })));
    const node = tree.body[0].body[0].init;
    assert.strictEqual(node.literalType, 'string');
    return node;
}

describe('Java text block values', () => {
    it('preserves escaped trailing spaces after removing incidental whitespace', () => {
        const block = literal('"""\n    first\\s   \n     \n    second\\t\n    """');
        assert.strictEqual(block.value, 'first \n\nsecond\t\n', 'escaped whitespace');
        assert.deepStrictEqual(block.loc.start, { line: 1, column: 22 });
    });

    it('joins continued lines after stripping indentation and normalizing CRLF', () => {
        const block = literal('"""\r\n    a\\\r\n      b\\nend"""');
        assert.strictEqual(block.value, 'a  b\nend', 'line continuation');
    });

    it('decodes escapes once and respects the octal length limit', () => {
        const block = literal('"""\n    \\\\s|\\141|\\477|\\"|\\b\\f\\r\\t"""');
        assert.strictEqual(block.value, "\\s|a|'7|\"|\b\f\r\t", 'escape translation');
    });

    it('uses Java whitespace rules and the closing delimiter indentation', () => {
        const block = literal('"""\n\u2003\u2003\u2003x\u2003\n\u2003\u2003"""');
        assert.strictEqual(block.value, '\u2003x\n', 'Java whitespace');
    });

    it('processes Unicode escapes before indentation but leaves escaped backslashes intact', () => {
        const block = literal('"""\n\\u0020  x\\\\u0061\n   """');
        assert.strictEqual(block.value, 'x\\u0061\n', 'Unicode order');
    });

    it('counts a Unicode backslash when deciding which escapes are eligible', () => {
        const block = literal('"""\n  \\u005c\\\\u0061\n  """');
        assert.strictEqual(block.value, '\\a\n', 'backslash parity');
    });

    it('keeps ordinary strings in their existing spelling', () => {
        assert.strictEqual(literal('"a\\nb"').value, 'a\\nb');
    });
});
