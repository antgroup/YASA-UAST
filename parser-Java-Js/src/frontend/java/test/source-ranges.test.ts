import 'mocha'
import { assert } from 'chai'
import { parse } from '../parser'

function compile(source: string): any {
    return parse(source, { sourcefile: 'Demo.java' })
}

// Convert one-based, half-open source positions to offsets in the input string.
function slice(source: string, node: any): string {
    const lines = source.split('\n')
    const offset = ({ line, column }) =>
        lines.slice(0, line - 1).reduce((n, text) => n + text.length + 1, 0) + column - 1
    assert.equal(node.loc.sourcefile, 'Demo.java')
    return source.slice(offset(node.loc.start), offset(node.loc.end))
}

describe('Java source ranges', () => {
    it('covers the full class, method and parameter identifiers', () => {
        const source = 'class Demo { void read(int value) {} }'
        const cls = compile(source).body[0]
        const fn = cls.body[0]
        assert.equal(slice(source, cls.id), 'Demo')
        assert.equal(slice(source, fn.id), 'read')
        assert.equal(slice(source, fn.parameters[0].id), 'value')
        assert.equal(slice(source, fn.parameters[0]), 'int value')
        assert.equal(slice(source, fn), 'void read(int value) {}')
    })

    it('includes closing punctuation without extending the file by the EOF marker', () => {
        const source = 'class C { void run() { return; } }\n'
        const unit = compile(source)
        assert.equal(slice(source, unit.body[0]), source.trimEnd())
        assert.equal(slice(source, unit), source.trimEnd())
        assert.equal(compile('').loc.end.column, 1)
    })

    it('keeps a complete UTF-16 string token and excludes its following semicolon', () => {
        const source = 'class C { String s = "书📚"; }'
        const field = compile(source).body[0].body[0]
        assert.equal(slice(source, field.init), '"书📚"')
    })

    it('keeps the line and column of each endpoint together in generated switch nodes', () => {
        const source = [
            'class C { int f(int i) {',
            '  return switch (i) {',
            '    case 21 -> {',
            '      int longVariableName = i + 1;',
            '      yield longVariableName;',
            '    }',
            '    default -> 0;',
            '  };',
            '} }',
        ].join('\n')
        const lines = source.split('\n')
        let clauses = 0
        function check(node: any) {
            if (!node || typeof node !== 'object') return
            if (node.type === 'CaseClause') clauses++
            if (node.loc?.end) {
                const { line, column } = node.loc.end
                assert.isAtMost(column, lines[line - 1].length + 1, node.type)
            }
            Object.values(node).forEach(check)
        }
        check(compile(source))
        assert.isAtLeast(clauses, 1)
    })

    it('does not invert a range for a switch label with no statements', () => {
        const unit = compile('class C { void f(int n) { switch (n) { case 1, 2:\n case 3, 4: {} } } }')
        function check(node: any) {
            if (!node || typeof node !== 'object') return
            if (node.loc?.start && node.loc?.end) {
                const { start, end } = node.loc
                assert.isTrue(start.line < end.line ||
                    (start.line === end.line && start.column <= end.column), node.type)
            }
            Object.values(node).forEach(check)
        }
        check(unit)
    })

    for (const [name, eol] of [['LF', '\n'], ['CRLF', '\r\n']]) {
        it('ends a multiline text block on its closing line with ' + name, () => {
            const text = ['"""', '  first', '  next', '  """'].join(eol)
            const source = 'class C { String s = ' + text + '; }'
            const field = compile(source).body[0].body[0]
            assert.equal(slice(source, field.init), text)
        })
    }
})
