import 'mocha'
import { assert } from 'chai'
import { parseClassBody } from './utils'

function members(source: string): any[] {
    return parseClassBody(source, { sourcefile: 'Test.java' })
}

describe('Java declared type arguments', () => {
    it('keeps nested arguments and array elements in declaration order', () => {
        const [field] = members('java.util.Map<String, java.util.List<Integer[]>> data;')
        const map = field.varType
        assert.equal(map.id.name, 'java.util.Map')
        const [key, values] = map.typeArguments
        assert.equal(key.id.name, 'String')
        assert.equal(values.id.name, 'java.util.List')
        const [array] = values.typeArguments
        assert.equal(array.type, 'ArrayType')
        assert.equal(array.element.id.name, 'Integer')
    })

    it('retains method, parameter and local types independently of the diamond initializer', () => {
        const [method] = members(`
            java.util.List<String> convert(java.util.List<Long> ids) {
                java.util.ArrayList<String> names = new java.util.ArrayList<>();
                return names;
            }
        `)
        assert.equal(method.returnType.typeArguments[0].id.name, 'String')
        assert.equal(method.parameters[0].varType.typeArguments[0].id.name, 'Long')
        const local = method.body.body[0]
        assert.equal(local.varType.id.name, 'java.util.ArrayList')
        assert.equal(local.varType.typeArguments[0].id.name, 'String')
        assert.lengthOf(local.init.arguments, 0)
    })

    it('distinguishes upper and lower bounds without replacing wildcards with their bounds', () => {
        const [field] = members('java.util.Map<? extends Number, ? super java.util.List<String>> data;')
        const [key, value] = field.varType.typeArguments
        assert.equal(key.type, 'DynamicType')
        assert.isTrue(key._meta.isWildcard)
        assert.equal(key._meta.boundKind, 'extends')
        assert.equal(key._meta.bound.id.name, 'Number')
        assert.equal(value.type, 'DynamicType')
        assert.isTrue(value._meta.isWildcard)
        assert.equal(value._meta.boundKind, 'super')
        assert.equal(value._meta.bound.id.name, 'java.util.List')
        assert.equal(value._meta.bound.typeArguments[0].id.name, 'String')
    })

    it('keeps an unbounded wildcard distinct from a raw type', () => {
        const [typed, raw] = members('java.util.Map<String, ?>[] tables; java.util.Map raw;')
        const [key, value] = typed.varType.element.typeArguments
        assert.equal(key.id.name, 'String')
        assert.isTrue(value._meta.isWildcard)
        assert.isUndefined(value._meta.boundKind)
        assert.isUndefined(value._meta.bound)
        assert.isNull(raw.varType.typeArguments)
    })

    it('does not transfer enclosing type arguments to a member type', () => {
        const [, item, leaf] = members(`
            class Outer<T> { class Inner<U> {} class Leaf {} }
            Outer<String>.Inner<Integer> item;
            Outer<String>.Leaf leaf;
        `)
        assert.equal(item.varType.id.name, 'Outer.Inner')
        assert.lengthOf(item.varType.typeArguments, 1)
        assert.equal(item.varType.typeArguments[0].id.name, 'Integer')
        assert.equal(leaf.varType.id.name, 'Outer.Leaf')
        assert.isNull(leaf.varType.typeArguments)
    })
})
