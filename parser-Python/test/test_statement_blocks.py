import json
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from uast.builder import parse_single_file


def _parse(code):
    with tempfile.TemporaryDirectory() as tmp:
        source = Path(tmp) / 'sample.py'
        output = source.with_suffix('.json')
        source.write_text(code, encoding='utf-8')
        success, error = parse_single_file(str(source), str(output), verbose=True)
        assert success, error
        return json.loads(output.read_bytes())


def test_finally_imports():
    source = """try:
    prepare_workspace()
    done()
finally:
    import os, sys
    close()
"""
    stmt, = _parse(source)['body']
    finalizer = stmt['finalizer']
    assert [n['type'] for n in finalizer['body']] == [
        'VariableDeclaration', 'VariableDeclaration', 'ExpressionStatement',
    ]
    assert [n['id']['name'] for n in finalizer['body'][:2]] == ['os', 'sys']
    assert finalizer['loc']['start'] == {'line': 5, 'column': 5}
    assert finalizer['loc']['end'] == {'line': 6, 'column': 12}
    assert stmt['body']['loc']['start'] == {'line': 2, 'column': 5}
    assert stmt['body']['loc']['end'] == {'line': 3, 'column': 11}


def test_body_before_handlers():
    source = """try:
    work()
except ValueError:
    recover()
except TypeError:
    retry()
"""
    stmt, = _parse(source)['body']
    assert stmt['body']['loc']['start'] == {'line': 2, 'column': 5}
    assert stmt['body']['loc']['end'] == {'line': 2, 'column': 11}
    assert len(stmt['handlers']) == 2
    assert stmt['finalizer']['body'] == []


def test_nested_handlers():
    source = """try:
    try: run()
    except ValueError as err:
        from helpers import first, second
        fix(err)
finally: close()
"""
    outer, = _parse(source)['body']
    inner, = outer['body']['body']
    handler, = inner['handlers']
    block = handler['body']
    assert [item['type'] for item in block['body']] == [
        'VariableDeclaration', 'VariableDeclaration', 'ExpressionStatement',
    ]
    assert [item['id']['name'] for item in block['body'][:2]] == ['first', 'second']
    assert block['loc']['start'] == {'line': 4, 'column': 9}
    assert block['loc']['end'] == {'line': 5, 'column': 17}
    assert inner['body']['loc']['start'] == {'line': 2, 'column': 10}
    assert outer['finalizer']['loc']['start'] == {'line': 6, 'column': 10}


def test_loop_and_case_imports():
    source = """while pending:
    import alpha, beta as b
    break
match token:
    case 1:
        from mod import east as e, west
        run()
    case _:
        pass
"""
    loop, switch = _parse(source)['body']
    first, fallback = switch['cases']
    for block, names, last, start, end in [
        (loop['body'], ['alpha', 'b'], 'BreakStatement', (2, 5), (3, 10)),
        (first['body'], ['e', 'west'], 'ExpressionStatement', (6, 9), (7, 14)),
    ]:
        assert [item['type'] for item in block['body']] == ['VariableDeclaration', 'VariableDeclaration', last]
        assert [item['id']['name'] for item in block['body'][:2]] == names
        assert block['loc']['start'] == {'line': start[0], 'column': start[1]}
        assert block['loc']['end'] == {'line': end[0], 'column': end[1]}
    assert fallback['body']['body'][0]['type'] == 'Noop'


def test_nested_branch_and_loop_spans():
    source = """if ok:
    for x in items:
        read_item(x)
        done()
else:
    if retry: go()
"""
    stmt, = _parse(source)['body']
    loop, = stmt['consequent']['body']
    nested, = stmt['alternative']['body']
    assert stmt['consequent']['loc']['start'] == {'line': 2, 'column': 5}
    assert stmt['consequent']['loc']['end'] == {'line': 4, 'column': 15}
    assert loop['body']['loc']['start'] == {'line': 3, 'column': 9}
    assert loop['body']['loc']['end'] == {'line': 4, 'column': 15}
    assert stmt['alternative']['loc']['start'] == {'line': 6, 'column': 5}
    assert nested['consequent']['loc']['start'] == {'line': 6, 'column': 15}
    assert nested.get('alternative') is None


def test_async_loop_multiline_end():
    source = """async def run(rows):
    async for row in rows:
        await process(
            row
        )
"""
    fn, = _parse(source)['body']
    loop, = fn['body']['body']
    assert loop['_meta']['isAsync'] is True
    assert loop['body']['loc']['start'] == {'line': 3, 'column': 9}
    assert loop['body']['loc']['end'] == {'line': 5, 'column': 10}


if __name__ == '__main__':
    test_finally_imports()
    test_body_before_handlers()
    test_nested_handlers()
    test_loop_and_case_imports()
    test_nested_branch_and_loop_spans()
    test_async_loop_multiline_end()
