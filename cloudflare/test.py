"""Exercise an isolated HTTPS sample with two existing demo client configs."""
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import tempfile
from urllib.parse import urlsplit
from uuid import UUID

cli = Path(__file__).resolve().parents[1] / 'collab.cjs'
source = Path(sys.argv[1]).expanduser()


def run(device, *args, data=None, denied=None):
    result = subprocess.run(['node', cli, *args], input=data, text=True,
                            env=dict(os.environ, COLLAB_HOME=str(root / device)),
                            capture_output=True, timeout=30)
    if denied:
        assert result.returncode and f'Hub returned {denied}' in result.stderr, (args[0], denied, result.returncode, result.stderr[:80])
    elif result.returncode:
        raise RuntimeError(f'{device} {args[0]} failed {result.stderr[:80]}')
    elif args[0] != 'worker':
        return json.loads(result.stdout)


with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    clients = {}
    for name in ('alpha', 'beta'):
        cfg = json.loads((source / name / 'client.json').read_text())
        assert cfg['project'] == 'demo' and urlsplit(cfg['url']).scheme == 'https'
        clients[name] = cfg
        (root / name).mkdir()
        (root / name / 'client.json').write_text(json.dumps(cfg))
    assert clients['alpha']['url'] == clients['beta']['url']
    assert clients['alpha']['key'] != clients['beta']['key']

    (root / 'denied').mkdir()
    config = root / 'denied' / 'client.json'
    config.write_text(json.dumps(dict(clients['alpha'], key=secrets.token_hex(32))))
    run('denied', 'receive', denied=401)
    config.write_text(json.dumps(dict(clients['alpha'], project='other')))
    for args in [('receive',), ('context',), ('append', 'blocked'), ('send', 'beta', 'blocked')]:
        run('denied', *args, denied=403)

    stamp = secrets.token_hex(8)
    mail = run('alpha', 'send', 'beta', 'hello ' + stamp)
    inbox = run('beta', 'receive')
    assert any(m['id'] == mail['id'] and m['text'] == 'hello ' + stamp for m in inbox)
    note = run('beta', 'append', 'note ' + stamp)
    request = dict(jsonrpc='2.0', id=1, method='tools/call', params=dict(name='context'))
    reply = run('alpha', 'mcp', data=json.dumps(request) + '\n')
    notes = json.loads(reply['result']['content'][0]['text'])
    assert any(m['id'] == note['id'] and m['text'] == 'note ' + stamp for m in notes)

    # A fresh temporary worker must skip tasks from previous test runs.
    for row in inbox:
        if row.get('agent'):
            job = root / 'beta' / 'jobs' / str(UUID(row['id']))
            job.mkdir(parents=True)
            (job / 'sent').touch()
    policy = dict(senders=['alpha'], cwd=tmp, mode='headless',
                  agents=dict(echo=dict(provider='custom', executable='/bin/cat')))
    (root / 'beta' / 'worker.json').write_text(json.dumps(policy))
    task = run('alpha', 'send', 'beta@echo', stamp)
    run('beta', 'worker', 'once')
    messages = run('alpha', 'receive')
    assert all(m['to'] == 'alpha' and m['id'] != mail['id'] for m in messages)
    replies = [m for m in messages if m.get('replyTo') == task['id']]
    assert [m['status'] for m in replies] == ['running', 'completed']
    assert replies[-1]['text'].endswith(stamp)

print('PASS: HTTPS, invalid token, project isolation, inbox, shared MCP notes, worker replies')
