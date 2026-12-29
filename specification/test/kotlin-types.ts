import { compileUnit, CompileUnit } from '../dist'

const file: CompileUnit = compileUnit([], 'kotlin', '1.9', 'File.kt', '1')
const language: CompileUnit['language'] = 'kotlin'
// @ts-expect-error Unregistered languages must still fail type checking.
compileUnit([], 'not-a-language', '1', 'File.kt', '1')
