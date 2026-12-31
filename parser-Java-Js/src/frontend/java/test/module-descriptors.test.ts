import 'mocha'
import { assert } from 'chai'
import { readFileSync } from 'fs'
import { join } from 'path'
import { parse, ParserError } from '../parser'

const sourcefile = 'module-info.java'

describe('Java module descriptors', () => {
    it('keeps dependencies, exports and services in the example module in source order', () => {
        const source = readFileSync(join(__dirname, 'examples', sourcefile), 'utf8')
        const descriptor: any = parse(source, { sourcefile })._meta.javaModule
        assert.isDefined(descriptor)
        assert.equal(descriptor.name, 'var.var.base.var.mod1')
        assert.isTrue(descriptor.isOpen)
        assert.deepEqual(descriptor.directives, [
            { kind: 'exports', name: 'var.one.pkg' },
            { kind: 'exports', name: 'var.var.base', targets: ['var.net.foo'] },
            { kind: 'requires', name: 'var.var.core', modifiers: [] },
            { kind: 'requires', name: 'var.other.var', modifiers: ['transitive'] },
            { kind: 'requires', name: 'var.some.st', modifiers: ['static'] },
            { kind: 'uses', name: 'var.var.ext' },
            { kind: 'provides', name: 'var.svc', targets: ['var.impl'] },
        ])
    })

    it('distinguishes package opens from an open module and keeps combined modifiers', () => {
        const source = `module org.example.desktop {
            requires static transitive java.sql;
            opens org.example.model;
            opens org.example.ui to javafx.fxml;
        }`
        const descriptor: any = parse(source, { sourcefile })._meta.javaModule
        assert.isDefined(descriptor)
        assert.isFalse(descriptor.isOpen)
        assert.deepEqual(descriptor.directives, [
            { kind: 'requires', name: 'java.sql', modifiers: ['static', 'transitive'] },
            { kind: 'opens', name: 'org.example.model' },
            { kind: 'opens', name: 'org.example.ui', targets: ['javafx.fxml'] },
        ])
    })

    it('does not publish a partial descriptor after recovering from a truncated target list', () => {
        const source = 'module app { provides app.Service with app.First, ; }'
        assert.throws(() => parse(source, { sourcefile }), ParserError)
        const unit = parse(source, { sourcefile, tolerant: true })
        assert.isNotEmpty(unit.errors)
        assert.isUndefined(unit._meta.javaModule)
    })

    it('leaves ordinary compilation units unchanged', () => {
        const unit = parse('package app; class Main {}', { sourcefile: 'Main.java' })
        assert.equal(unit._meta.qualifiedName, 'app')
        assert.isUndefined(unit._meta.javaModule)
    })
})
