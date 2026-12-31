import json
import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from uast.builder import parse_single_file


def _parse(code):
    with tempfile.NamedTemporaryFile(mode="w", suffix=".py", delete=False) as source:
        source.write(code)
        source_path = source.name
    output_path = source_path + ".json"
    try:
        success, error = parse_single_file(source_path, output_path, verbose=True)
        assert success, error
        with open(output_path) as output:
            return json.load(output)
    finally:
        os.unlink(source_path)
        if os.path.exists(output_path):
            os.unlink(output_path)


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


if __name__ == '__main__':
    test_finally_imports()
    test_body_before_handlers()
    test_nested_handlers()
