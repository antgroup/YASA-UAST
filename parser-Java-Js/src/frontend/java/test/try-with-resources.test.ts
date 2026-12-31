import 'mocha'
import { assert } from 'chai'
import { parse } from '../parser'

function parseTry(statement: string): any {
    const ast: any = parse(`
        class Demo {
            void read(java.io.Reader source) throws java.io.IOException {
                ${statement}
            }
        }
    `, { sourcefile: 'Demo.java' })
    assert.equal(ast.type, 'CompileUnit')
    const method = ast.body[0].body.find((node: any) => node.id?.name === 'read')
    const result = method.body.body[0]
    assert.equal(result.type, 'TryStatement')
    return result
}

describe('Java try-with-resources', function () {
    it('keeps declared resource types and initializer dependencies in source order', function () {
        const result = parseTry(`
            try (java.io.Reader input = new java.io.StringReader("sample");
                 java.io.BufferedReader buffered = new java.io.BufferedReader(input)) {
                buffered.readLine();
            }
        `)
        assert.isTrue(result.body._meta.hasResources)
        const [resources, call] = result.body.body
        assert.equal(resources.type, 'Sequence')
        assert.lengthOf(resources.expressions, 2)
        const [input, buffered] = resources.expressions
        assert.equal(input.type, 'VariableDeclaration')
        assert.equal(input.id.name, 'input')
        assert.equal(input.varType.type, 'ScopedType')
        assert.equal(input.varType.id.name, 'java.io.Reader')
        assert.equal(input.init.callee.property.name, 'StringReader')
        assert.equal(buffered.id.name, 'buffered')
        assert.equal(buffered.varType.id.name, 'java.io.BufferedReader')
        assert.equal(buffered.init.arguments[0].name, 'input')
        assert.equal(call.callee.object.name, 'buffered')
        assert.equal(call.callee.property.name, 'readLine')
    })

    it('distinguishes an existing resource from a var declaration with catch and finally', function () {
        const result = parseTry(`
            try (source; var suffix = new java.io.StringReader("!")) {
                source.read();
                suffix.read();
            } catch (java.io.IOException error) {
                throw error;
            } finally {
                System.out.flush();
            }
        `)
        const [resources, first, second] = result.body.body
        const [source, suffix] = resources.expressions
        assert.equal(source.type, 'Identifier')
        assert.equal(source.name, 'source')
        assert.equal(suffix.type, 'VariableDeclaration')
        assert.equal(suffix.id.name, 'suffix')
        assert.equal(suffix.varType.type, 'DynamicType')
        assert.equal(first.callee.object.name, 'source')
        assert.equal(second.callee.object.name, 'suffix')
        assert.equal(result.handlers[0].body.body[0].argument.name, 'error')
        assert.equal(result.finalizer.body[0].callee.property.name, 'flush')
    })

    it('leaves an ordinary try block free of resource initialization', function () {
        const result = parseTry('try { source.read(); } finally { source.close(); }')
        assert.isNotTrue(result.body._meta?.hasResources)
        assert.lengthOf(result.body.body, 1)
        assert.equal(result.body.body[0].callee.property.name, 'read')
    })
})
