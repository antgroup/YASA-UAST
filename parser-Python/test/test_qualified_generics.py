import json
import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from uast.builder import parse_single_file


def _parse(code):
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", suffix=".py", delete=False) as source:
        source.write(code)
        source_path = source.name
    output_path = source_path + ".json"
    try:
        success, error = parse_single_file(source_path, output_path, verbose=True)
        assert success, error
        with open(output_path, encoding="utf-8") as output:
            return json.load(output)
    finally:
        os.unlink(source_path)
        if os.path.exists(output_path):
            os.unlink(output_path)


def qualified_name(node):
    parts = []
    while node is not None:
        assert node['type'] == 'ScopedType'
        assert node['id']['type'] == 'Identifier'
        parts.append(node['id']['name'])
        node = node['scope']
    return '.'.join(reversed(parts))


def test_distinct_modules():
    source = """x: client.Box[str]
y: server.Box[str]
"""
    types = [stmt['varType'] for stmt in _parse(source)['body']]
    assert [qualified_name(t) for t in types] == ['client.Box', 'server.Box']
    for t in types:
        assert t['typeArguments'][0]['kind'] == 'string'


def test_nested_signature():
    source = 'def f(x: app.api.Pair[int, client.Box[str]]) -> server.Box[int]: pass'
    fn, = _parse(source)['body']
    pair = fn['parameters'][0]['varType']
    assert qualified_name(pair) == 'app.api.Pair'
    first, second = pair['typeArguments']
    assert first['kind'] == 'number'
    assert qualified_name(second) == 'client.Box'
    assert second['typeArguments'][0]['kind'] == 'string'
    assert qualified_name(fn['returnType']) == 'server.Box'
    assert fn['returnType']['typeArguments'][0]['kind'] == 'number'


def test_source_ranges():
    source = """x: (client.api.
    Ｂox[
        str
    ])
"""
    decl, = _parse(source)['body']
    box = decl['varType']
    assert qualified_name(box) == 'client.api.Box'

    def span(node):
        start, end = node['loc']['start'], node['loc']['end']
        return start['line'], start['column'], end['line'], end['column']

    assert span(box) == (1, 5, 4, 6)
    assert span(box['id']) == (2, 5, 2, 10)
    assert span(box['scope']) == (1, 5, 1, 15)
    assert span(box['scope']['id']) == (1, 12, 1, 15)
    assert span(box['scope']['scope']['id']) == (1, 5, 1, 11)


def test_compat_source_and_computed_base():
    source = "async: pkg.Box[int]\nx: factory().Box[int]"
    legacy, computed = _parse(source)['body']
    assert qualified_name(legacy['varType']) == 'pkg.Box'
    loc = legacy['varType']['id']['loc']
    assert loc['end']['column'] - loc['start']['column'] == len('Box')
    assert computed['varType']['type'] == 'DynamicType'
    assert computed['varType']['typeArguments'][0]['kind'] == 'number'


def test_standard_collections():
    source = 'def f(x: typing.List[int]) -> typing.Dict[str, int]: pass'
    fn, = _parse(source)['body']
    assert fn['parameters'][0]['varType']['type'] == 'ArrayType'
    assert fn['returnType']['type'] == 'MapType'


if __name__ == '__main__':
    test_distinct_modules()
    test_nested_signature()
    test_source_ranges()
    test_compat_source_and_computed_base()
    test_standard_collections()
