import json
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from uast.builder import parse_single_file


def _parse(code):
    with tempfile.TemporaryDirectory() as directory:
        source = Path(directory) / "sample.py"
        output = source.with_suffix(".json")
        source.write_text(code, encoding="utf-8")
        success, error = parse_single_file(str(source), str(output), verbose=True)
        assert success, error
        return json.loads(output.read_text(encoding="utf-8"))


def test_mixed_contexts():
    sequence, = _parse('with begin(key()), acquire() as item, lock:\n    use(item)')['body']
    assert sequence['type'] == 'Sequence'
    first, bound, last, body = sequence['expressions']
    assert first['type'] == last['type'] == 'ExpressionStatement'
    call = first['expression']
    assert call['callee']['name'] == 'begin'
    assert call['arguments'][0]['callee']['name'] == 'key'
    assert first['loc'] == call['loc']
    assert call['loc']['start']['column'] == 6
    assert call['loc']['end']['column'] == 18
    assert bound['type'] == 'VariableDeclaration'
    assert bound['id']['name'] == 'item'
    assert bound['init']['callee']['name'] == 'acquire'
    assert last['expression']['name'] == 'lock'
    assert body['expression']['callee']['name'] == 'use'


def test_nested_contexts():
    source = """with outer():
    with inner():
        done()
"""
    sequence, = _parse(source)['body']
    outer, nested = sequence['expressions']
    inner, body = nested['expressions']
    assert [stmt['expression']['callee']['name'] for stmt in (outer, inner, body)] == [
        'outer', 'inner', 'done'
    ]


def test_async_context():
    source = """async def run():
    async with session.transaction():
        await save()
"""
    fn, = _parse(source)['body']
    sequence, = fn['body']['body']
    assert sequence['_meta']['isAsync'] is True
    context, body = sequence['expressions']
    assert context['type'] == 'ExpressionStatement'
    member = context['expression']['callee']
    assert member['object']['name'] == 'session'
    assert member['property']['name'] == 'transaction'
    assert body['loc']['start']['line'] == 3


if __name__ == '__main__':
    test_mixed_contexts()
    test_nested_contexts()
    test_async_context()
