import * as jsParser from './frontend/javascript/parser';
import * as javaParser from './frontend/java/parser';
import * as path from 'path';
// import * as UAST from '../uast-types/src/index';
import * as UAST from '@ant-yasa/uast-spec';

export { version } from '../package.json';

export enum LanguageType {
    LANG_JAVASCRIPT,
    LANG_JAVA,
    OTHER
}

export class Parser {
    private opts: Record<string, any>;

    constructor(opts: Record<string, any> | null) {
        this.opts = opts ?? {};
    }

    parse(content: string, opts: any): UAST.Node {
        // A per-call path replaces the constructor's path for this parse only.
        const file = opts?.filename != null || opts?.sourcefile != null ? opts : this.opts;
        const filename = file.filename ?? file.sourcefile ?? '';
        const sourcefile = file.sourcefile ?? file.filename;

        // LANG_JAVASCRIPT is zero and must take precedence over inference.
        const langType = opts?.language ?? this.opts.language ??
            (path.extname(filename).toLowerCase() === '.java'
                ? LanguageType.LANG_JAVA
                : LanguageType.LANG_JAVASCRIPT);

        switch (langType) {
            case LanguageType.LANG_JAVASCRIPT:
                return jsParser.parse(content, { ...opts, sourcefile });
            case LanguageType.LANG_JAVA:
                return javaParser.parse(content, { ...opts, sourcefile: sourcefile ?? '' });
            default:
                throw new Error(`Language type: ${langType} not supported`);
        }
    }
}
