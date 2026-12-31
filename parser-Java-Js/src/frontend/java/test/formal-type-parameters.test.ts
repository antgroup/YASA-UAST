import 'mocha'
import { assert } from 'chai'
import { parse } from '../parser'

function declarations(source: string): any[] {
    const unit = parse(source, { sourcefile: 'Example.java' })
    return unit.body.map(node => node.type === 'ExportStatement' ? node.argument : node)
}

function signature(owner: any) {
    assert.isArray(owner._meta.typeParameters)
    return owner._meta.typeParameters.map((param: any) =>
        [param.id.name, ...param.bounds.map((bound: any) => bound.id.name)])
}

describe('Java formal type parameters', () => {
    it('keeps ordered intersection bounds and locations separate from supertypes', () => {
        const source = `public class Example<
    Key extends Number & java.io.Serializable, V
> implements Runnable { public void run() {} }`
        const [example] = declarations(source)
        assert.deepEqual(signature(example), [['Key', 'Number', 'java.io.Serializable'], ['V']])
        assert.deepEqual(example.supers.map((s: any) => s.name), ['Runnable'])
        const [key] = example._meta.typeParameters
        assert.equal(key.id.type, 'Identifier')
        assert.equal(key.id.loc.sourcefile, 'Example.java')
        assert.deepEqual(key.id.loc.start, { line: 2, column: 5 })
        assert.equal(key.bounds[1].type, 'ScopedType')
        assert.deepEqual(key.bounds[1].loc.start, { line: 2, column: 26 })
    })

    it('keeps shadowed class, constructor and method parameters on their own declarations', () => {
        const [box] = declarations(`class Box<T extends Number> {
            <T extends CharSequence> Box(T text) {}
            <T, U extends T> U echo(T key, U value) { return value; }
            void plain(java.util.List<String> names) {}
        }`)
        const [ctor, echo, plain] = box.body
        assert.deepEqual(signature(box), [['T', 'Number']])
        assert.deepEqual(signature(ctor), [['T', 'CharSequence']])
        assert.deepEqual(signature(echo), [['T'], ['U', 'T']])
        assert.deepEqual(ctor.parameters.map((p: any) => p.id.name), ['text'])
        assert.deepEqual(echo.parameters.map((p: any) => p.id.name), ['key', 'value'])
        assert.isUndefined(plain._meta.typeParameters)
    })

    it('keeps generic interface methods and nested records independent', () => {
        const [factory] = declarations(`interface Factory<T> {
            <R extends CharSequence> R convert(T item);
            default <S extends Comparable<S>> S identity(S value) { return value; }
            record Entry<K, V extends Number>(K key, V value) {}
        }`)
        const [convert, identity, entry] = factory.body
        assert.deepEqual(signature(factory), [['T']])
        assert.deepEqual(signature(convert), [['R', 'CharSequence']])
        assert.deepEqual(signature(identity), [['S', 'Comparable']])
        assert.deepEqual(signature(entry), [['K'], ['V', 'Number']])
        const ctor = entry.body.find((m: any) => m._meta.isConstructor)
        assert.isUndefined(ctor._meta.typeParameters)
        assert.deepEqual(ctor.parameters.map((p: any) => p.id.name), ['key', 'value'])
    })

    it('keeps declaration annotations off the first and subsequent bounds', () => {
        const [box] = declarations('class Box<@Decl T extends @Base Number & @Extra Runnable> {}')
        assert.deepEqual(signature(box), [['T', 'Number', 'Runnable']])
        const [param] = box._meta.typeParameters
        const names = (annotations: any[]) => annotations.map(a => a.id.name)
        assert.deepEqual(names(param.annotations), ['Decl'])
        assert.deepEqual(names(param.bounds[0]._meta.annotations), ['Base'])
        assert.deepEqual(names(param.bounds[1]._meta.annotations), ['Extra'])
    })
})
