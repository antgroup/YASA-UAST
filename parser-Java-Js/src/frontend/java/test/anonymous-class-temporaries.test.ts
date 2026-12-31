import 'mocha'
import { assert } from 'chai'
import * as UAST from '@ant-yasa/uast-spec'
import { parse } from '../parser'
import { parse as parseJavaScript } from '../../javascript/parser'

const source = `class Demo {
    Object first = new Object() { int x = 1; };
    Object second = new Object() { int y = 2; };
}`
const parseDemo = () => parse(source, { sourcefile: 'Demo.java' })

describe('Java anonymous class temporaries', () => {
    it('produces the same tree on repeated parses of a file', () => {
        assert.deepEqual(parseDemo(), parseDemo())
    })

    it('does not depend on the number of preceding JavaScript imports', () => {
        const opts = { sourcefile: 'other.js', language: 'javascript' }
        parseJavaScript('', opts)
        const expected = parseDemo()
        parseJavaScript("import a from 'a'; import b from 'b';", opts)
        assert.deepEqual(parseDemo(), expected)
    })

    it('uses a distinct receiver per instance for the assignments and result', () => {
        const receivers: string[] = []
        UAST.traverseFast(parseDemo(), node => {
            if (!UAST.isSequence(node)) return
            const [decl, assignment, result] = node.expressions
            if (!UAST.isVariableDeclaration(decl) || !UAST.isNewExpression(decl.init)) return
            if (!UAST.isAssignmentExpression(assignment) || !UAST.isMemberAccess(assignment.left)) {
                throw new Error('Expected a member assignment on the anonymous instance')
            }
            assert.deepEqual(assignment.left.object, decl.id)
            assert.deepEqual(result, decl.id)
            receivers.push((decl.id as UAST.Identifier).name)
        })
        assert.lengthOf(receivers, 2)
        assert.notEqual(receivers[0], receivers[1])
    })
})
