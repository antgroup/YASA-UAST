import { strict as assert } from 'assert';
import type { CompileUnit } from '@ant-yasa/uast-spec';
import { LanguageType, Parser } from '../src';

describe('public Parser language selection', () => {
    // Both frontends accept this input, so a successful parse alone proves nothing.
    const source = 'class Demo {}';

    it('selects Java by filename and preserves its source location', () => {
        const opts = Object.freeze({ filename: 'src/Demo.java' });
        const unit = new Parser(null).parse('package sample; public class Demo {}', opts) as CompileUnit;
        assert.equal(unit.language, 'java');
        assert.equal(unit.uri, opts.filename);
        assert.equal(unit.body[0].loc.sourcefile, opts.filename);
        assert.equal(unit._meta.qualifiedName, 'sample');
    });

    it('uses a constructor filename and allows a per-call path to replace it', () => {
        const parser = new Parser({ filename: 'C:\\src\\Demo.JAVA' });
        const first = parser.parse(source, {}) as CompileUnit;
        assert.equal(first.language, 'java');
        assert.equal(first.uri, 'C:\\src\\Demo.JAVA');
        const next = parser.parse(source, { filename: 'demo.ts' }) as CompileUnit;
        assert.equal(next.language, 'javascript');
        assert.equal(next.body[0].loc.sourcefile, 'demo.ts');
    });

    it('uses sourcefile as a fallback and respects an explicit source label', () => {
        const parser = new Parser({});
        const unit = parser.parse(source, { sourcefile: 'Demo.java' }) as CompileUnit;
        assert.equal(unit.language, 'java');
        const labeled = parser.parse(source, { filename: 'Demo.java', sourcefile: 'virtual' }) as CompileUnit;
        assert.equal(labeled.uri, 'virtual');
    });

    it('honors a per-call JavaScript override without changing the next parse', () => {
        const parser = new Parser({ language: LanguageType.LANG_JAVA });
        const opts = { language: LanguageType.LANG_JAVASCRIPT, filename: 'Demo.java' };
        assert.equal((parser.parse(source, opts) as CompileUnit).language, 'javascript');
        assert.equal((parser.parse(source, { filename: 'other.js' }) as CompileUnit).language, 'java');
    });

    it('keeps explicit JavaScript ahead of filename inference', () => {
        const parser = new Parser({ language: LanguageType.LANG_JAVASCRIPT });
        assert.equal((parser.parse(source, { filename: 'Demo.java' }) as CompileUnit).language, 'javascript');
    });

    it('accepts explicit Java for an in-memory source without a path', () => {
        const parser = new Parser(null);
        const unit = parser.parse(source, { language: LanguageType.LANG_JAVA }) as CompileUnit;
        assert.equal(unit.language, 'java');
        assert.equal(unit.uri, '');
    });

    it('defaults to JavaScript for missing, extensionless and unknown filenames', () => {
        const parser = new Parser({});
        for (const filename of [undefined, 'Demo', 'Demo.java.txt', 'demo.mjs', 'demo.cjs']) {
            assert.equal((parser.parse(source, { filename }) as CompileUnit).language, 'javascript');
        }
    });

    it('still rejects unsupported explicit languages', () => {
        const parser = new Parser(null);
        assert.throws(() => parser.parse(source, { language: LanguageType.OTHER, filename: 'Demo.java' }),
            /not supported/);
    });
});
