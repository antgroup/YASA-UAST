import 'mocha'
import { assert } from 'chai'
import { parse } from '../parser'

function declaration(source: string): any {
    return parse(source, { sourcefile: 'Shapes.java' }).body[0]
}

const names = (ids: any[]) => ids.map(id => id.name)

describe('Java explicit permits clauses', () => {
    it('keeps class parents separate from permitted subtypes', () => {
        const cls = declaration('sealed class Shape extends Base implements Named, Sized permits Circle, Square {}')
        assert.deepEqual(names(cls.supers), ['Base', 'Named', 'Sized'])
        assert.deepEqual(names(cls._meta.permits), ['Circle', 'Square'])
        assert.isTrue(cls._meta.isSealed)
    })

    it('preserves qualified names and the locations of individual references', () => {
        const cls = declaration('sealed class Shape permits\n  Outer.Circle,\n  Outer.Square {}')
        assert.isEmpty(cls.supers)
        const [circle, square] = cls._meta.permits
        assert.equal(circle.type, 'Identifier')
        assert.equal(circle.name, 'Outer.Circle')
        assert.equal(square.name, 'Outer.Square')
        assert.equal(circle.loc.sourcefile, 'Shapes.java')
        assert.equal(circle.loc.start.line, 2)
        assert.equal(square.loc.start.line, 3)
    })

    it('handles sealed interfaces with and without an extends list', () => {
        const shape = declaration('sealed interface Shape extends Sized, Named permits Circle {}')
        assert.isTrue(shape._meta.isInterface)
        assert.deepEqual(names(shape.supers), ['Sized', 'Named'])
        assert.deepEqual(names(shape._meta.permits), ['Circle'])
        const color = declaration('sealed interface Color permits Red, Blue {}')
        assert.isEmpty(color.supers)
        assert.deepEqual(names(color._meta.permits), ['Red', 'Blue'])
    })

    it('does not invent a permits list when the clause is absent', () => {
        for (const source of ['class A implements B {}', 'interface A extends B {}',
            'sealed class A {} final class B extends A {}']) {
            assert.isUndefined(declaration(source)._meta.permits)
        }
    })

    it('keeps permitted types on the declaration inside a public export', () => {
        const exported = declaration('public sealed interface Shapes permits Disc {} final class Disc implements Shapes {}')
        assert.equal(exported.type, 'ExportStatement')
        assert.deepEqual(names(exported.argument._meta.permits), ['Disc'])
        assert.isUndefined(exported._meta.permits)
    })
})
