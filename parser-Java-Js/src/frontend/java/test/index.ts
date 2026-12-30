import fs from 'fs'
import { assert } from 'chai'
import path from 'path'
import * as parser from '../parser'
import testCases from './benchmark/benchmark.json';

describe('Java file', function () {
    it('preserves the source path, package and class in test.java', function () {
        const sourcefile = path.resolve(__dirname, 'benchmark', 'test.java')
        const ast = parser.parse(fs.readFileSync(sourcefile, 'utf8'), { sourcefile })
        assert.equal(ast.uri, sourcefile)
        assert.equal(ast._meta.qualifiedName, 'java.xxx')
        const person = ast.body.find(node => node.type === 'ClassDefinition')
        assert.nestedPropertyVal(person, 'id.name', 'Person')
    })
})

describe('Java AST', function () {
    for (const caseName in testCases) {
        if (caseName.startsWith('_test')) {
            const testCase = testCases[caseName];
            it(caseName.substring(5), function () {
                const ast: any = testCase.parse(testCase.test, { sourcefile: '' });
                if (testCase.debug) {
                    console.log(JSON.stringify(stripMeta(ast), null, 2));
                }
                assertNodeEqual(ast, testCase.expected);
            })
        }

    }
})



function assertNodeEqual(node, expected) {
    node = stripMeta(node);
    expected = stripMeta(expected);
    assert.deepEqual(node, expected);
}

function stripMeta(node) {
    if (!node) {
        return;
    }
    if (Array.isArray(node)) {
        return node.map(n => stripMeta(n));
    }
    if (node instanceof Object) {
        if (node._meta && Object.keys(node._meta).length === 0) {
            delete node._meta;
        }
        delete node.loc;
        delete node.version;
        for (const prop in node) {
            stripMeta(node[prop]);
        }
        return node;
    }

    return node;
}

